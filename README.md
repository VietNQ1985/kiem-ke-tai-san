# Kiểm Kê Tài Sản Cuối Năm (PWA + Firebase)

Web app kiểm kê tài sản dùng trên máy tính, iPhone và Android. Hỗ trợ cài ra màn hình chính, quét QR/Barcode, đồng bộ dữ liệu dùng chung theo thời gian thực qua Firebase Firestore (vẫn hoạt động khi mất mạng và tự đồng bộ khi có mạng).

## 1. Cấu hình Firebase (để nhiều người dùng chung dữ liệu)
1. Vào https://console.firebase.google.com → **Create a project** (tắt Google Analytics cho nhanh).
2. **Authentication** → Get started → bật **Anonymous** (Đăng nhập ẩn danh) → Save.
3. **Firestore Database** → Create database → chọn vùng gần (VD: `asia-southeast1` Singapore) → chọn Production mode.
4. Vào tab **Rules** của Firestore → dán toàn bộ nội dung file `firestore.rules` → bấm **Publish**.
5. Vào **Project settings** (biểu tượng bánh răng) → **Your apps** → bấm biểu tượng Web `</>` → đặt tên app → Register app → copy đoạn `firebaseConfig` dán vào file `firebase-config.js` rồi commit/push lên GitHub.

## 2. Đưa lên Vercel
1. Vào https://vercel.com → đăng nhập bằng GitHub.
2. **Add New → Project** → chọn repo `kiem-ke-tai-san` → bấm **Deploy** (không cần chỉnh build settings).
3. Mỗi khi cập nhật `firebase-config.js` hoặc code rồi push lên GitHub, Vercel sẽ tự động deploy lại.

## 3. Cách sử dụng nhiều người
- **Người phụ trách:** mở web → Cài đặt → nhập danh sách tài sản từ Excel → đặt **Mã PIN** (≥ 6 ký tự) → bấm **Tạo đợt mới**.
- **Người cùng kiểm kê:** mở cùng link web → Cài đặt → nhập **Mã PIN** → bấm **Tham gia**.

## Cấu trúc
- `index.html` – khung giao diện
- `styles.css` – giao diện mobile-first, sáng/tối, hỗ trợ tai thỏ iPhone
- `app.js` – logic kiểm kê, quét mã, nhập/xuất Excel, in biên bản & tem QR
- `cloud.js` – đồng bộ thời gian thực & offline qua Firebase Firestore
- `firebase-config.js` – cấu hình Firebase Web App
- `firestore.rules` – quy tắc bảo mật Firestore theo mã PIN
- `sw.js`, `manifest.json`, `icon*` – PWA offline / cài đặt
