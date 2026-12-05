import { Link } from "react-router";
import { Button } from "../components/ui/button";
export function Component() {
  return (
    <div className="container error-page">
      <p className="eyebrow">404 · LẠC KHỎI KHUNG HÌNH</p>
      <h1>Không tìm thấy trang</h1>
      <p>
        Đường dẫn này không tồn tại. Cùng quay lại và chọn một câu chuyện khác.
      </p>
      <Button asChild>
        <Link to="/">Về trang chủ</Link>
      </Button>
    </div>
  );
}
