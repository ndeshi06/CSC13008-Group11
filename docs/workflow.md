# Git Workflow

## Branches
- `main`: stable branch, được protect.
- `feat/<issue>-<short-name>`: feature work.
- `fix/<issue>-<short-name>`: bug fix.
- `docs/<issue>-<short-name>`: cập nhật documentation.

Ví dụ:
- `feat/12-web-app-shell`
- `feat/15-api-health`
- `docs/8-week1-architecture`

## Commit convention
Viết commit message ngắn gọn và mô tả rõ thay đổi:
- `feat(web): add initial route shell`
- `feat(api): add health endpoint`
- `docs: add week 1 architecture`
- `test(api): add health endpoint test`
- `chore: configure pull request CI`

## Pull Request checklist
- [ ] Đã link issue.
- [ ] Scope tập trung.
- [ ] Đã cập nhật setup/build/test instructions nếu cần.
- [ ] Không có credentials hoặc file `.env`.
- [ ] CI pass.
- [ ] Có ít nhất một teammate review.
- [ ] Có screenshots nếu thay đổi UI.

## Leader review
Kiểm tra correctness, scope, consistency với architecture, tests và khả năng merge branch mà không làm hỏng `main`.
