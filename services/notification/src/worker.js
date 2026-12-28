
import net from 'node:net';
import nodemailer from 'nodemailer';
import QRCode from 'qrcode';

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[char]);
}

function retryAt(attempt, now = Date.now()) {
  return new Date(
    now + Math.min(6 * 60 * 60_000, 30_000 * (2 ** Math.max(0, attempt - 1))),
  );
}

function messageFor(row) {
  if (row.template === 'booking-confirmed') {
    const { bookingCode, tickets } = row.data;

    const textTickets = tickets
      .map((ticket) => `${ticket.seat}: ${ticket.qrPayload}`)
      .join('\n');

    const htmlTickets = tickets
      .map((ticket, index) => `
        <li>
          <strong>${escapeHtml(ticket.seat)}</strong><br>
          <img
            alt="Ma ve ${escapeHtml(ticket.seat)}"
            src="cid:ticket-${index}"
            width="180"
            height="180"
          >
        </li>
      `)
      .join('');

    return {
      subject: `Cinema - Booking ${escapeHtml(bookingCode)} confirmed`,
      text: `Booking ${bookingCode} has been confirmed.\n${textTickets}`,
      html: `
        <p>Booking <strong>${escapeHtml(bookingCode)}</strong> has been confirmed.</p>
        <ul>${htmlTickets}</ul>
      `,
    };
  }

  if (row.template === 'booking-cancelled') {
    const { bookingCode } = row.data;

    return {
      subject: `Cinema - Booking ${escapeHtml(bookingCode)} cancelled`,
      text: `Your booking ${bookingCode} has been cancelled.`,
      html: `
        <p>
          Your booking
          <strong>${escapeHtml(bookingCode)}</strong>
          has been cancelled.
        </p>
        <p>If you have questions, please contact the cinema.</p>
      `,
    };
  }

  const verify = row.template === 'verify-email';
  const actionUrl = escapeHtml(row.data.actionUrl);
  const label = verify ? 'Xác thực email' : 'Đặt lại mật khẩu';

  return {
    subject: `Cinema - ${label}`,
    text: `${label}: ${row.data.actionUrl}\nLiên kết hết hạn lúc ${row.data.expiresAt}.`,
    html: `
      <p>${label} tài khoản Cinema.</p>
      <p><a href="${actionUrl}">${label}</a></p>
      <p>Liên kết hết hạn lúc ${escapeHtml(row.data.expiresAt)}.</p>
    `,
  };
}

function createMailer(env) {
  const auth = env.MAIL_USER
    ? { auth: { user: env.MAIL_USER, pass: env.MAIL_PASSWORD } }
    : {};

  if (env.MAIL_SMTP_SOCKET) {
    return nodemailer.createTransport({
      host: 'localhost',
      port: 25,
      secure: false,
      ...auth,
      getSocket(_options, callback) {
        const socket = net.connect(env.MAIL_SMTP_SOCKET);
        let settled = false;

        const onError = (error) => {
          if (settled) return;
          settled = true;
          socket.destroy();
          callback(error);
        };

        socket.once('error', onError);
        socket.once('connect', () => {
          if (settled) return;
          settled = true;
          socket.removeListener('error', onError);
          callback(null, { connection: socket });
        });
      },
    });
  }

  return nodemailer.createTransport({
    host: env.MAIL_HOST ?? '127.0.0.1',
    port: Number(env.MAIL_PORT ?? 1025),
    secure: false,
    ...auth,
  });
}

export function createNotificationWorker({ db, env = process.env, transport } = {}) {
  const mailer = transport ?? createMailer(env);

  let running = false;

  return async function sendOne() {
    if (!db || running) return false;

    running = true;

    try {
      const row = await db.transaction(async (trx) => {
        const item = await trx('notification_messages')
          .whereIn('status', ['queued', 'failed'])
          .where('available_at', '<=', new Date())
          .orderBy('created_at')
          .forUpdate()
          .skipLocked()
          .first();

        if (!item) return null;

        const attemptCount = item.attempt_count + 1;

        await trx('notification_messages')
          .where({ id: item.id })
          .update({
            status: 'failed',
            attempt_count: attemptCount,
            available_at: retryAt(attemptCount),
            last_error_code: null,
          });

        return { ...item, attempt_count: attemptCount };
      });

      if (!row) return false;

      try {
        const message = messageFor(row);

        const attachments = row.template === 'booking-confirmed'
          ? await Promise.all(row.data.tickets.map(async (ticket, index) => ({
            filename: `ticket-${index + 1}.png`,
            content: await QRCode.toBuffer(ticket.qrPayload, {
              width: 240,
              margin: 1,
            }),
            contentType: 'image/png',
            cid: `ticket-${index}`,
          })))
          : [];

        await mailer.sendMail({
          from: env.MAIL_FROM ?? 'Cinema Demo <cinema@localhost>',
          to: row.recipient_email,
          ...message,
          attachments,
        });

        await db('notification_messages')
          .where({ id: row.id })
          .update({
            status: 'sent',
            sent_at: new Date(),
            last_error_code: null,
          });
      } catch (error) {
        const code = /^[A-Z0-9_-]{1,64}$/.test(String(error.code ?? ''))
          ? String(error.code)
          : 'DELIVERY_FAILED';

        await db('notification_messages')
          .where({ id: row.id })
          .update({ last_error_code: code });
      }

      return true;
    } finally {
      running = false;
    }
  };
}
