# API hạn sử dụng

Chạy backend cục bộ bằng `pnpm start:dev` với cấu hình đã cấp. Prefix mặc định là `http://localhost:3000/api/v1`. Dùng Content-Type application/json. **Dry run vẫn có thể đọc Google Sheets**. Chỉ chạy ví dụ với backend giả lập nếu cần cách ly Google. Dùng `pnpm test:e2e` để kiểm thử với dữ liệu giả.

## Dữ liệu đầu vào

Cả hai route nhận branchId trên URL dưới dạng chuỗi đúng 6 chữ số. Service kiểm tra chi nhánh có tồn tại. Body chỉ chấp nhận các trường sau.

| Trường | Quy tắc |
| --- | --- |
| barcode | Chuỗi bắt buộc, bỏ khoảng trắng hai đầu, giữ số 0 đầu và mã chữ, không được rỗng |
| expiryDate | Ngày lịch hợp lệ YYYY-MM-DD, bắt buộc |
| stockQuantity | Chỉ dùng khi lưu. Số nguyên an toàn JSON từ 0, bắt buộc khi requiresStockQuantity là true. Không nhận null hoặc chuỗi |

Không gửi branchId, spreadsheetId, dryRun hoặc trường khác trong body.

## POST /branches/:branchId/expirations/preview

Xem trước quyết định tồn kho. Không đưa yêu cầu vào hàng đợi ghi.

```sh
curl -X POST http://localhost:3000/api/v1/branches/925719/expirations/preview \
  -H 'Content-Type: application/json' \
  -d '{"barcode":"8809143459483","expiryDate":"2027-02-20"}'
```

Ví dụ HTTP 200 vào ngày 01/01/2027 theo giờ Việt Nam với sản phẩm giả lập.

```json
{"success":true,"data":{"barcode":"8809143459483","productName":"Sản phẩm mẫu","expiryDate":"2027-02-20","shelfLifeDays":100,"remainingDays":50,"remainingPercent":50,"status":"NEAR_EXPIRY","requiresStockQuantity":true,"stockAction":"UPDATE"},"timestamp":"2027-01-01T03:00:00.000Z"}
```

Phần trăm bằng số ngày còn lại chia cho hạn sử dụng rồi nhân 100, không làm tròn hoặc giới hạn trong khoảng 0–100.

| Điều kiện theo thứ tự xét | status | Cần tồn kho | stockAction |
| --- | --- | --- | --- |
| Hạn sử dụng không hợp lệ, phần trăm null | UNKNOWN | Không | CLEAR |
| Ngày còn lại âm | EXPIRED | Có | UPDATE |
| Hết hạn hôm nay | EXPIRES_TODAY | Có | UPDATE |
| Còn tối đa 50% | NEAR_EXPIRY | Có | UPDATE |
| Còn trên 50% | NORMAL | Không | CLEAR |

## POST /branches/:branchId/expirations

```sh
curl -X POST http://localhost:3000/api/v1/branches/925719/expirations \
  -H 'Content-Type: application/json' \
  -d '{"barcode":"8809143459483","expiryDate":"2027-02-20","stockQuantity":0}'
```

Ví dụ HTTP 200 sau khi xử lý xong.

```json
{"success":true,"data":{"requestId":"94590b27-09b5-4cd4-91cd-210dad937ab1","barcode":"8809143459483","dryRun":true,"status":"DRY_RUN_COMPLETED"},"timestamp":"2027-01-01T03:00:00.000Z"}
```

Controller kiểm tra đầu vào rồi gọi service. Mỗi lần lưu đều tính lại từ dữ liệu sản phẩm và hạn sử dụng trong OUTPUT, kể cả khi chưa preview. Backend chọn đích TEST và kiểm tra barcode tại dòng đích. Các cột dự kiến là C, H, J. CLEAR dùng chuỗi rỗng cho tồn kho, UPDATE giữ cả giá trị 0. Không ghi cột I.

Batching gom tối đa 50 mục theo đích và chế độ, giữ thứ tự và các barcode trùng. Coordinator dùng mutex theo đích. Mỗi yêu cầu chờ kết quả riêng đến khi xử lý hoàn tất. Task 05 giữ dryRun=true nên không ghi thật. BATCH_COMPLETED với dryRun=false chỉ mô phỏng trong test của luồng này. Acknowledgement không chứa dữ liệu đọc lại.

## Lỗi

Ví dụ HTTP 400 khi gửi ngày không tồn tại.

```json
{"success":false,"statusCode":400,"code":"VALIDATION_ERROR","message":"Validation failed","errors":["expiryDate must be a valid date in YYYY-MM-DD format"],"path":"/api/v1/branches/925719/expirations","timestamp":"2027-01-01T03:00:00.000Z"}
```

errors có thể vắng mặt. path bỏ query string. Client nên xử lý theo code.

| HTTP | code | Cách xử lý |
| --- | --- | --- |
| 400 | BAD_REQUEST, VALIDATION_ERROR, STOCK_QUANTITY_REQUIRED | Kiểm tra JSON, URL, ngày và tồn kho |
| 404 | BRANCH_NOT_FOUND, PRODUCT_NOT_FOUND, OUTPUT_BARCODE_NOT_FOUND, NOT_FOUND | Kiểm tra chi nhánh, danh mục, dòng OUTPUT và route |
| 409 | DUPLICATE_OUTPUT_BARCODE, OUTPUT_ROW_MISMATCH | Kiểm tra các dòng trùng và vị trí barcode |
| 503 | QUEUE_CAPACITY_EXCEEDED, BATCHING_SHUTTING_DOWN, BATCHING_SHUTDOWN_TIMEOUT, EXPIRATION_WRITE_UNAVAILABLE | Kiểm tra hàng đợi và tình trạng dịch vụ |
| 500 | EXPIRATION_BATCH_FAILED, INTERNAL_SERVER_ERROR | Đối chiếu log máy chủ |

Lỗi 5xx trả thông báo chung Internal server error. Khi timeout hoặc batch thất bại, kết quả ghi có thể chưa xác định. Không tự động gửi lại. Queue và mutex chỉ hoạt động trong bộ nhớ từng instance. Trước khi bật ghi thật cần đánh giá lưu bền, idempotency, đồng bộ nhiều instance, xác thực, phân quyền chi nhánh và CORS.

## Postman

Import [collection v2.1](../postman/barcode-scan-api.postman_collection.json). Đặt baseUrl, branchId và barcode khớp fixture của backend giả lập. Chọn barcode có trong danh mục, OUTPUT và đúng dòng TEST, shelfLifeDays nguyên từ 2 trở lên. Dành 999999 cho chi nhánh không tồn tại. Chạy Products trước rồi chạy các thư mục theo thứ tự. Script tính ngày theo Asia/Ho_Chi_Minh. Nếu thiếu hạn dùng hợp lệ, kiểm tra fixture trước khi diễn giải kết quả UNKNOWN. Hai ca cuối kiểm tra server từ chối thay đổi cấu hình qua body.
