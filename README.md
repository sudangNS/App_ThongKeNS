# Thống kê NS – Quét QR & nhập sản lượng

Web app chạy trên **Vercel**. Công nhân/thống kê tổ quét QR trên phiếu pallet → xem thông tin **chi tiết, cụm, sản phẩm**
→ chọn pallet → nhập sản lượng cho **1 hoặc nhiều công đoạn của chi tiết đó tại tổ đó** trong 1 lần lưu.

Dữ liệu: Google Sheet `Data NSCN` (`1VVW7Zrdw-KmO2HLIh1nchKE8DRGWDtd2hCrS-e_aKUU`).
Không cần build, không có thư viện npm.

## Giao diện điện thoại / máy tính (cùng 1 địa chỉ)

| Mở bằng | Hiện | Source |
|---|---|---|
| Điện thoại, máy tính bảng, app đã cài | App quét QR / nhập sản lượng (`/`) | `public/index.html`, `app.js`, `views.js` |
| Máy tính | Báo cáo sản lượng, phiếu sản xuất, in phiếu pallet (`/web/`) – trước là project **Thong_Ke_NSCN** (Cloudflare Pages, đã đóng) | `public/web/` |

- Đoạn script đầu `public/index.html` và `public/web/index.html` tự chuyển trang theo thiết bị.
  Chọn cố định: `/?giaodien=app` hoặc `/web/?giaodien=web` (nhớ trong trình duyệt). Trong app có nút *Thêm → Giao diện máy tính*,
  trên web có link *📱 Giao diện điện thoại*.
- Web máy tính đọc Sheet qua `GET /api/sheet/:name` và `GET /api/me` (`api/_lib/ops/web.js`, gộp trong `api/admin.js`):
  dùng chung service account, cache bảng, đăng nhập Google, tab Users và phân quyền NS1/NS2 với app → **không cần cấu hình thêm**.
- Quyền tab trên web: mọi tài khoản active trong Users xem *Báo cáo sản lượng* + *Phiếu sản xuất*; *Kiểm tra dữ liệu* cho kỹ thuật / quản trị.
- "⟳ Làm mới" chỉ đọc lại Google khi bản trong cache cũ hơn 30 giây (chống lỗi 429).

## Mã QR

`<part_ref>-<team_id>`, với `team_id` lấy đúng theo tab **To** (thêm/đổi tổ trong Sheet là app tự hiểu). Ví dụ: `LSX-02-1626-03-W003-T-TC`.
App cũng nhận dạng ngắn `LSX-02-1626-03-W003-TC` và mã công đoạn `mo_route_id` (vd `…-W002-S06`).

| Mã tổ | `MO Routing.stage_group` | Tab `To` |
|---|---|---|
| SC | Sơ chế | T-SC |
| TC | Tinh chế | T-TC |
| LR | Lắp ráp | T-LR |
| DM | Dầu | T-DM |
| DG | Đóng gói | T-DG |

- Tổ của công đoạn = theo `stage_group`, **trừ khi Works List phân công lại**: dòng Works List có `team_id` khác nhóm gốc của `work_id`
  (VD `TC01 Bào 4 mặt` đặt `team_id = T-SC`) → công đoạn cùng tên thuộc nhóm gốc đó chuyển sang tổ mới. Công đoạn trùng tên ở nhóm khác
  không bị ảnh hưởng (VD "Chà nhám" của Dầu màu vẫn thuộc DM). Pallet mở trước khi đổi phân công vẫn được nhận đúng tổ theo SL đã nhập.
- Chỉ hiện và chỉ nhận các công đoạn của chi tiết **thuộc tổ trong mã**. Server kiểm tra lại, nên không thể nhập lẫn công đoạn của tổ khác.
- Quét mã không có hậu tố tổ thì app vẫn hiện thông tin và cho chọn tổ.
- Quét được bằng camera điện thoại, máy quét cầm tay (gõ vào ô + Enter) hoặc mở link `/?code=…`.

## Đọc / ghi Sheet

| Tab | Đọc | Ghi |
|---|---|---|
| MO Routing, MO, MO Detail, Product, BOM Wood, Works List | ✔ | – (chỉ thêm cột tiêu đề `nha_may` lúc deploy) |
| Users, To | ✔ (phân quyền) | – (chỉ thêm cột tiêu đề `nha_may` lúc deploy) |
| Pallet | ✔ | Thêm pallet mới; giao → `status = Chờ nhận`, `closed_at`, `closed_by`; nhận → `Đã nhận`, `received_at`, `received_by` + pallet mới tại tổ nhận (`from_pallet_id`, `qty_in`); trả lại → `Trả lại` + lý do trong `note` |
| Transfer | ✔ | 1 dòng mỗi lần chuyển LSX: `transfer_id, from_part_ref, to_part_ref, bom_line_id, up_to_step, qty, reason, created_by, created_at` |
| Pallet Log | ✔ | 1 dòng / công đoạn / lần lưu: `log_id, pallet_id, mo_route_id, work_date (dd/mm/yyyy), worker, qty, [qty_ng], note, created_by, created_at` + cột luồng xác nhận: `nha_may, status, confirmed_by, confirmed_at, approved_by, approved_at, updated_by, updated_at, edit_note, review_note` (app tự thêm) |
| Pallet Log History | ✔ | App tự tạo. 1 dòng mỗi lần sửa / xoá dòng Pallet Log: `hist_id, log_id, action, status_before, changes (cũ → mới), reason, by, at` |
| Maintenance | ✔ | App tự tạo khi bật bảo trì lần đầu. Dòng 2: `on, until, note, updated_by, updated_at` |
| Scan | – | 1 dòng mỗi lần quét: `scan_id, mo_route_id, scanned_by, scanned_at` |

- App ghi theo **tên cột ở dòng tiêu đề**, nên thêm hay đổi thứ tự cột không làm lệch dữ liệu. Muốn ghi hàng NG thì thêm cột `qty_ng` vào Pallet Log, ô nhập NG sẽ tự hiện.
- Số đã làm của mỗi công đoạn = max(`MO Routing.qty_done`, tổng `Pallet Log.qty`), cùng quy tắc với báo cáo sản lượng của app cũ. App **không sửa** MO Routing.
- **Sửa / xoá** dòng nhập: sửa thẳng trên dòng đó; xoá = đổi `status = Đã xoá` (không xoá dòng). Mỗi lần sửa / xoá ghi 1 dòng vào **Pallet Log History**. Dữ liệu cũ dạng "dòng âm HUỶ" được script deploy chuyển thành *Đã xoá*.
- Chữ người dùng nhập (số pallet, lô, ghi chú…) được ghi dạng text, nên không bị Sheet tự đổi thành ngày hay chạy thành công thức.

## Phân quyền

1. **Đăng nhập Google**: email phải có trong tab **Users** với `active = TRUE`. Nếu đặt `ALLOWED_DOMAIN` thì chỉ nhận email thuộc tên miền đó.
2. **Quyền theo tổ** (tab **To**, nhiều email cách nhau dấu phẩy):
   - **Thống kê** = `thong_ke_emails` (hoặc cột tuỳ chọn `Users.teams`, VD `SC, TC`): nhập sản lượng, chuyển LSX.
   - **Tổ trưởng** = `manager_email` (`Users.role = Tổ trưởng`; ghi nhiều email cách dấu phẩy cho cả **tổ phó**): **xác nhận SL** của tổ, quét chỉ xem thông tin (không có khung nhập), **Giao** pallet của tổ mình, **Nhận / Trả lại** pallet giao tới tổ mình.
   - `role` bắt đầu bằng *Admin, Quản trị, Kỹ thuật, Quản đốc, Quản lý, Giám đốc*: mọi quyền ở mọi tổ (giao/nhận thay khi tổ trưởng vắng, mở lại pallet, huỷ dòng của người khác).
   - `role = Xem`: chỉ xem.
3. Khoá người dùng bằng cách đặt `active = FALSE`, có tác dụng sau tối đa khoảng 1 phút.
4. **Sửa / xoá SL**: thống kê sửa, xoá được khi dòng còn *Chờ xác nhận*. Tổ trưởng đã xác nhận (hoặc đã duyệt) thì **chỉ kỹ thuật** sửa / xoá được, bắt buộc ghi lý do.
   **Duyệt SL** (chuyển sang OEE): kỹ thuật **hoặc** quản đốc. Kỹ thuật = role bắt đầu *Admin, Quản trị, Kỹ thuật*; duyệt = thêm *Quản đốc*.
5. Ngày làm không được ở tương lai. Người không phải quản lý chỉ được nhập lùi tối đa `MAX_BACKDATE_DAYS` ngày (mặc định 7).

## Giao nhận, Trên chuyền, Sản lượng, Chuyển LSX

Tab dưới đáy: **Quét · Việc · Trên chuyền · Sản lượng · Thêm**. Giao diện chọn ở tab Thêm: Theo máy / Sáng / Tối (nhớ theo từng máy).

- **Màn chi tiết sau khi quét**: tổng quan (LSX, SP, cụm, kích thước, nguyên liệu, SL nhận vào / đang làm / đã giao) → cụm, SP (thu gọn)
  → Pallet đang làm → Pallet đã giao → nút **Nhập sản lượng** (pop-up 3 bước: chọn pallet / pallet mới → nhập song song → xác nhận).
  Lỗi chặn lưu; cảnh báo phải tick "đã kiểm tra"; server kiểm tra lại.
- **Nhập nhảy cóc**: công đoạn trong tổ bị bỏ trống mà công đoạn sau (trên cùng pallet) nhiều hơn → hỏi có ghi bù không.
  Đồng ý → thêm dòng Pallet Log cho công đoạn bị bỏ qua (`note = "Bù CĐ bỏ qua"`), SL = phần thiếu. Công đoạn đã nhập nhưng ít hơn thì không tự sửa, chỉ cảnh báo.

- **Vòng đời pallet**: thống kê tổ A nhập SL (*Đang làm*) → tổ trưởng A **Giao** (*Chờ nhận*, khoá nhập) →
  tổ trưởng tổ sau **Nhận đủ** (*Đã nhận*, tạo pallet cùng số tại tổ sau) hoặc **Trả lại** + lý do (*Trả lại*, về tổ A sửa rồi giao lại).
  Không sửa SL khi nhận. Giao tới = tổ của công đoạn kế; chi tiết xong tổ cuối → tổ của bước đầu cụm/SP cha (thường Lắp ráp, không tạo pallet mới).
  SL giao = SL của pallet ở bước cuối của tổ. SP xong đóng gói → **Hoàn thành pallet**.
- **Chuông**: số pallet đang chờ tổ mình nhận (cập nhật mỗi 60 giây khi app mở). Bấm → tab Việc.
- **Trên chuyền** (tính theo SL như app Thong_Ke_NSCN, không phụ thuộc trạng thái pallet): tồn = SL công đoạn trước đã xong − SL công đoạn sau đã làm.
  Khác tổ → *Chờ làm* ở đầu vào tổ sau (gồm hàng đã nhận nhưng tổ sau chưa khai báo); cùng tổ → *đang làm dở*; xong bước cuối chi tiết/cụm → *Chờ ráp* ở tổ ráp.
  Phần trên pallet chưa giao / đã giao chưa nhận vẫn tính ở tổ giao. Lọc tổ; tổng m³ gỗ, chi tiết/cụm/SP; tuổi tồn FIFO, cảnh báo ≥ 3 ngày.
- **Sản lượng** ngày/tuần/tháng: **SL tổ = SL đã nhập (Pallet Log, theo ngày làm) ở công đoạn CUỐI CÙNG thuộc tổ trong quy trình của
  từng chi tiết / cụm / SP** – không cố định theo tên công đoạn, mỗi chi tiết có công đoạn cuối riêng. Không suy diễn (cụm đã ráp không tự cộng cho
  chi tiết con chưa nhập). Tổ còn công đoạn phía sau trên cụm/SP cha thì bước trước chưa tính: Dầu màu chỉ tính Nhúng dầu / Nhúng dầu 2
  (không tính Cán dầu); Lắp ráp chỉ tính Ráp thành phẩm nếu SP có công đoạn này, không thì tính Nguội của cụm. Dòng huỷ trừ, chuyển LSX không tính.
  m³ tinh theo `BOM Wood.m3_finish`; toàn nhà máy = SP xong đóng gói; so với kỳ trước. Mở tổ → bảng công đoạn (m³ qua công đoạn, phần “cuối tổ”);
  bấm công đoạn → các chi tiết đã chạy qua trong kỳ, nhóm theo LSX → sản phẩm, nhãn “cuối tổ” cho chi tiết mà công đoạn đó là công đoạn cuối của tổ.
- **Nhật ký thống kê** (nút *Nhật ký* ở tab Sản lượng, hoặc tab Thêm): dòng thời gian trong 1 ngày theo giờ bấm lưu, mới nhất trước, nhóm theo giờ –
  nhập SL, ghi bù công đoạn bỏ qua, huỷ dòng, chuyển LSX, giao / nhận / trả lại pallet. Lọc theo tổ và loại; dòng nhập lùi ngày có nhãn “ngày làm”;
  nhãn “tính SL” cho công đoạn được cộng vào sản lượng tổ. Chạm 1 dòng để mở chi tiết.
- **Đồng bộ sản xuất** (tab Thêm → *Đồng bộ sản xuất*, hoặc nút *Đồng bộ* ở tab Trên chuyền; `GET /api/sync`): xem tổ sau đã đủ bộ để làm chưa.
  2 điểm đồng bộ: **Cho Lắp ráp** = cụm ← chi tiết (xong Tinh chế / Cán dầu); **Cho Đóng gói** = SP ← cụm (xong Lắp ráp + Nhúng dầu) và CT rời.
  Bộ của 1 thành phần = SL đã xong công đoạn cuối (suy diễn như Trên chuyền) ÷ SL cần cho 1 cha; *đủ bộ* = thành phần ít bộ nhất;
  *ráp được ngay* = đủ bộ − số cha đã làm bước đầu. Trạng thái: **Nghẽn** (hết bộ để ráp nhưng các thành phần về không đều – tổ sau đang chờ),
  **Lệch bộ** (còn bộ nhưng về không đều), **Đủ bộ**; mặc định ẩn cụm/SP chưa có hàng về và đã xong. Thành phần thiếu = phần còn thiếu để bằng
  thành phần về nhiều nhất (không vượt SL đơn), chia theo nơi đang nằm (tổ · công đoạn, gần xong trước; còn lại = chưa vào chuyền / chưa ráp).
  2 cách xem: **Theo LSX / SP** (nhóm LSX → dòng SP, sắp theo hạn giao, lọc LSX) và **Cần dí theo tổ** (mỗi tổ: chi tiết/cụm phải đẩy, bao nhiêu, cho cụm/SP nào).
- **Chuyển LSX** (thống kê/quản lý): chỉ chi tiết, chỉ giữa 2 LSX cùng `bom_line_id`, SL ≤ số đã ghi ở mọi công đoạn chuyển.
  Ghi tab Transfer + cặp dòng Pallet Log −SL / +SL (`note = "CHUYỂN <id> …"`), không tính vào sản lượng ngày, không huỷ được – hoàn tác bằng chuyển ngược lại.
## Xác nhận & duyệt sản lượng (→ OEE)

`Pallet Log.status`: **Chờ xác nhận** → **Đã xác nhận** → **Đã duyệt**; xoá = **Đã xoá**.

1. **Thống kê nhập** → *Chờ xác nhận*: **chưa tính** vào sản lượng, chưa giao / đóng pallet được. Thống kê sửa, xoá tự do.
2. **Tổ trưởng / tổ phó xác nhận** (tab Việc, hoặc màn chi tiết sau khi quét) → *Đã xác nhận*: tính sản lượng. Người vừa là thống kê vừa là tổ trưởng
   được tự xác nhận nhưng vẫn phải làm 2 thao tác riêng. Sai thì **Trả về** kèm lý do (`review_note`).
3. **Kỹ thuật / quản đốc duyệt TỔNG THEO NGÀY** (màn *Duyệt sản lượng → OEE*): mỗi ngày 1 bảng theo tổ (số dòng, SL tính tổ, m³) → **Duyệt tổng ngày**.
   Tổng sai → *Mở các dòng*: mở trang riêng của ngày đó (mỗi dòng có chi tiết / cụm / SP / LSX, tổng công đoạn trước → sau dòng này, người nhập); kỹ thuật sửa trực tiếp (có lý do, lưu lịch sử) hoặc trả về thống kê. Có người sửa thêm trong lúc đang xem → báo lệch số, phải tải lại.
4. **OEE đọc thẳng tab Pallet Log**: lấy dòng `status = Đã duyệt`, lọc nhà máy theo `nha_may`, **bỏ qua** dòng có `note` bắt đầu bằng `CHUYỂN` (chuyển LSX, không phải sản lượng).

Dòng có `status` trống (dữ liệu trước bản này) được tính như cũ cho tới khi script deploy chuyển đổi.

## NS1 / NS2

Chung 1 Sheet, phân biệt bằng cột **`nha_may`** (không dùng cột `MO.factory` có sẵn – cột đó do nơi khác ghi và đang sai).

- `MO.nha_may` quyết định nhà máy của LSX → MO Detail, MO Routing, Pallet, Pallet Log, Transfer theo LSX. Ô trống = **NS1**.
- **Phân quyền riêng từng nhà máy**: `Users.nha_may` / `To.nha_may`. 1 người có thể có nhiều dòng Users (mỗi dòng 1 nhà máy, vai trò khác nhau)
  hoặc 1 dòng ghi `NS1, NS2`. Tab To có dòng riêng cho tổ của từng nhà máy. Ô trống = NS1.
- `Works List.nha_may` trống = công đoạn dùng chung mọi nhà máy.
- Trong app: nút **NS1 / NS2** góc trên để đổi nhà máy (chỉ hiện nhà máy được phân quyền). Bắt đầu nhập NS2: điền `NS2` vào các dòng MO, Users, To của NS2.

## Chế độ bảo trì

Kỹ thuật vào **Thêm → Chế độ bảo trì**, nhập **giờ dự kiến kết thúc** (bắt buộc) + ghi chú → **Bật bảo trì**.

- Mọi request của người khác bị chặn (HTTP 503) → app hiện **trang bảo trì** với giờ dự kiến, thời gian còn lại, ghi chú; tự kiểm tra lại mỗi 30 giây.
  Kỹ thuật / quản trị vẫn dùng bình thường (có thanh nhắc "Đang bảo trì"). Có hiệu lực ≤ 15 giây.
- Người đang nhập dở: trang bảo trì phủ lên trên, không xoá màn hình; thao tác bị chặn được báo **chưa lưu** → hết bảo trì kiểm tra rồi lưu lại.
- **Không tự tắt** khi quá giờ (trang báo "đã quá giờ dự kiến") – kỹ thuật bấm **Tắt bảo trì**.
- Dự phòng khi Google Sheet hỏng: biến môi trường `MAINTENANCE=1` (+ `MAINTENANCE_UNTIL` dạng ISO, `MAINTENANCE_NOTE`) rồi redeploy; tắt = xoá biến, redeploy.

## Chuyển đổi dữ liệu bản "xác nhận / duyệt + NS1/NS2" (đã xong)

Script `scripts/deploy-once.mjs` đã chạy lúc build Production ngày 03/12/2026 (build log: "Còn lại cần đổi: 0") và đã được gỡ.
Phần dự phòng vẫn giữ: kỹ thuật vào **Thêm → Chuyển đổi dữ liệu cũ** (`api/_lib/ops/migrate.js`, `api/_lib/migrate.js`)
nếu phát hiện dòng Pallet Log cũ chưa chuyển (thêm cột `nha_may`, 10 cột trạng thái Pallet Log, tab Pallet Log History). Chạy lại an toàn.

> **Giới hạn Vercel Hobby: tối đa 12 serverless function / deploy** (mỗi file `api/*.js` = 1 function; vượt là deploy lỗi `exceeded_serverless_functions_per_deployment`).
> Hiện đang dùng đủ 12. Thêm API mới → thêm thao tác vào `api/admin.js` + rewrite trong `vercel.json`, không tạo file mới trong `api/`. `test/limits.test.js` chặn trước khi deploy.

## Triển khai (làm theo đúng thứ tự)

Vì sao phải theo thứ tự này: OAuth Client ID (bước 3) cần biết địa chỉ app, mà địa chỉ app chỉ có sau khi tạo project trên Vercel (bước 2).
App deploy lần đầu khi chưa có khoá vẫn mở được, chỉ báo *“Máy chủ chưa cấu hình GOOGLE_CLIENT_ID”*. Đó là bình thường.

### Bước 1 – Đưa code lên GitHub ✅ (đã làm)

Repo: `https://github.com/sudangNS/App_ThongKeNS` (nhánh `main`). Mỗi lần push lên `main` sau này, Vercel sẽ tự deploy lại.

### Bước 2 – Project Vercel ✅ (đã làm)

- Project `thongkenghiason` (team `nghia-son`), nối với GitHub `sudangNS/App_ThongKeNS`. **Mỗi lần push lên `main`, Vercel tự deploy bản chính.**
- **APP_URL = `https://thongkenghiason.vercel.app`**. Function chạy ở Singapore (`sin1`).
- Đã đặt sẵn `SESSION_SECRET` và `ALLOWED_DOMAIN`.
- Kiểm tra cấu hình: mở `APP_URL/api/health`. Kết quả chỉ ghi có/không cho từng mục, không lộ giá trị.

### Bước 3 – Google Cloud: tạo OAuth Client ID (cho nút “Đăng nhập Google”)

Đăng nhập <https://console.cloud.google.com> bằng email công ty (`@nghiason.com.vn`).

1. **Tạo project**: bấm ô chọn project ở thanh trên cùng → **New Project**. Đặt tên `ThongKeNS` → **Create**. Sau đó chọn project vừa tạo.
2. **Màn hình đồng ý (consent screen)**: menu ☰ → **APIs & Services → OAuth consent screen** (giao diện mới gọi là **Google Auth Platform**) → **Get started**.
   - App name: `Thống kê NS`. User support email: email của bạn → Next.
   - Audience: **Internal**, để chỉ người có email công ty đăng nhập được → Next.
   - Contact email: email của bạn → Next → tick đồng ý → **Create**.
3. **Tạo Client**: vào **Clients** (hoặc *Credentials → Create credentials → OAuth client ID*).
   - Application type: **Web application**. Name: `ThongKeNS Web`.
   - **Authorized JavaScript origins** → **Add URI** → dán **APP_URL** = `https://thongkenghiason.vercel.app`. Không có dấu `/` ở cuối.
   - *Authorized redirect URIs*: để trống.
   - Bấm **Create** rồi copy **Client ID** (dạng `xxxx.apps.googleusercontent.com`). Từ đây gọi là **CLIENT_ID**.

### Bước 4 – Google Cloud: tạo Service Account (để app đọc/ghi Sheet)

Vẫn trong project `ThongKeNS`:

1. **Bật API**: ☰ → **APIs & Services → Library** → tìm `Google Sheets API` → **Enable**.
2. **Tạo Service Account**: ☰ → **IAM & Admin → Service Accounts** → **Create service account**.
   - Name: `thongke-sheet` → **Create and continue**. Bỏ qua phần cấp role → **Done**.
   - Copy email của nó, dạng `thongke-sheet@thongkens-xxxx.iam.gserviceaccount.com`. Từ đây gọi là **SA_EMAIL**.
3. **Tạo khoá**: bấm vào service account vừa tạo → tab **Keys** → **Add key → Create new key → JSON → Create**.
   Máy sẽ tải về 1 file `.json`. Đây là khoá bí mật: không gửi qua chat, không đưa vào thư mục code.
   > Nếu báo lỗi *“Service account key creation is disabled”*: tổ chức đang bật chính sách chặn tạo khoá.
   > Cần quản trị Google Workspace vào **IAM & Admin → Organization Policies**, tìm `iam.disableServiceAccountKeyCreation`,
   > và tắt chính sách này riêng cho project `ThongKeNS`.
4. **Chia sẻ Sheet**: mở Google Sheet `Data NSCN` → **Share** → dán **SA_EMAIL** → quyền **Editor** → bỏ tick *Notify people* → **Share**.
   > Nếu Google báo không thể chia sẻ ra ngoài tổ chức: quản trị Workspace cần cho phép chia sẻ với email `iam.gserviceaccount.com`.

### Bước 5 – Nhập khoá vào Vercel và deploy lại

1. Vercel → project `thongkenghiason` → **Settings → Environment Variables**. Thêm từng biến, áp cho cả Production và Preview:

   | Key | Value |
   |---|---|
   | `GOOGLE_CLIENT_ID` | **CLIENT_ID** ở bước 3 |
   | `GOOGLE_SERVICE_ACCOUNT_JSON` | Mở file `.json` ở bước 4 bằng Notepad, copy **toàn bộ** nội dung rồi dán vào |
   | `SESSION_SECRET` | Chuỗi ngẫu nhiên ≥ 32 ký tự |
   | `ALLOWED_DOMAIN` | `nghiason.com.vn` |

2. **Deployments** → bản deploy mới nhất → nút **⋯** → **Redeploy**. Biến môi trường chỉ có hiệu lực ở lần deploy mới.

### Bước 6 – Cấp quyền người dùng trong Sheet

- Tab **Users**: mỗi người 1 dòng `email | full_name | role | active=TRUE`.
- Tab **To**: điền email thống kê của từng tổ vào cột `thong_ke_emails`, nhiều email cách nhau bằng dấu phẩy.
  (Xem mục *Phân quyền* ở trên.)

### Bước 7 – Kiểm tra

1. Mở **APP_URL** trên điện thoại và đăng nhập Google.
2. Mở `APP_URL/?code=LSX-02-1626-01-W002-SC`, hoặc quét QR trên một phiếu pallet đã in. Phải thấy thông tin Tay ghế / Cụm hông / Zamora Lounge Chair.
3. Nhập thử 1 số lượng nhỏ, kiểm tra trong tab `Pallet Log` có dòng mới, rồi bấm **Huỷ** để trả lại số cũ.

| Thông báo lỗi | Cách xử lý |
|---|---|
| `Máy chủ chưa cấu hình GOOGLE_CLIENT_ID` | Chưa làm bước 5 hoặc chưa Redeploy |
| Nút Google báo `origin_mismatch` / `invalid_client` | **APP_URL** ở bước 3.3 sai (thừa `/`, thiếu `https://`, sai tên) |
| `Service Account chưa được chia sẻ quyền Sheet` | Làm lại bước 4.4 |
| `Email … chưa có trong tab Users` | Làm bước 6 |

### Biến môi trường tuỳ chọn

| Biến | Mặc định |
|---|---|
| `SHEET_ID` | Sheet Data NSCN |
| `SESSION_HOURS` | 12 (giờ phải đăng nhập lại) |
| `MAX_BACKDATE_DAYS` | 7 (số ngày được nhập lùi) |
| `FACTORIES` | `NS1,NS2` |
| `DEFAULT_FACTORY` | nhà máy đầu tiên (NS1) – nhà máy của ô `nha_may` trống |
| `FACTORY_COLUMN` | `nha_may` (tên cột nhà máy) |
| `MAINTENANCE`, `MAINTENANCE_UNTIL`, `MAINTENANCE_NOTE` | trống – bảo trì dự phòng khi Sheet hỏng (xem *Chế độ bảo trì*) |

## Cấu trúc

```
public/                 giao diện điện thoại (HTML/CSS/JS thuần)
  vendor/html5-qrcode.min.js   thư viện quét QR 2.3.8 (Apache-2.0), lưu cục bộ
  web/                  giao diện máy tính: báo cáo sản lượng, phiếu sản xuất, in phiếu pallet (từ Thong_Ke_NSCN)
api/
  auth.js               GET: phiên hiện tại · POST: đăng nhập Google · DELETE: đăng xuất
  scan.js               GET ?code=…: thông tin + công đoạn của tổ + pallet + nhật ký
  output.js             POST: nhập sản lượng (add) / sửa (edit) / xoá (delete)
  review.js             GET/POST: xác nhận (tổ trưởng), duyệt tổng ngày (kỹ thuật / quản đốc), trả về
  admin.js              gộp các API ít dùng (rewrite giữ đường dẫn cũ, xem vercel.json):
                        /api/health (kiểm tra cấu hình), /api/maintenance (GET trạng thái bảo trì – công khai, POST bật/tắt – kỹ thuật),
                        /api/migrate (chuyển đổi dữ liệu cũ – xoá lần deploy sau),
                        /api/me + /api/sheet/:name (giao diện máy tính, ops/web.js); mã ở api/_lib/ops/
  pallet.js             POST: đóng / mở lại pallet
  _lib/                 google.js (Sheets API), data.js (cache + quyền), session.js, domain.js, util.js,
                        factory.js (NS1/NS2), review.js, maintenance.js, migrate.js
test/                   test tích hợp với Google giả lập
```

Cache trong function: danh mục 2–10 phút, Pallet/Pallet Log 10 giây. Trước mỗi lần ghi, app luôn đọc lại Pallet và Pallet Log mới nhất.

## Test

```
node --test test/*.test.js
```

Cần Node.js 20 trở lên. Test giả lập Google, không đụng vào Sheet thật.
