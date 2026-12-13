# Security Specification — Máquinas de Coser CM – Talleres Medina

## 1. Data Invariants
1. **Strict Multi-Tenant Client Isolation**: Every `clients`, `machines`, `services`, `quotes`, `appointments`, `notifications`, `history`, and `photos` document carries an immutable `ownerUid`. Only the owning authenticated user (`request.auth.uid == ownerUid`) or a verified administrator (`isAdmin()`) may read or list those records.
2. **Admin Financial & Operational Privacy**: `expenses`, `workshopSettings` writes, `catalogItems` writes, and `blockedSlots` writes are strictly restricted to verified administrators (`request.auth.token.email_verified == true` and bootstrapped admin email or `/admins/{uid}`).
3. **Photo Authorization Gate**: Clients may only read `services/{serviceId}/photos/{photoId}` documents when `visibleToClient == true`. Admin-uploaded internal diagnostic/repair photos remain hidden until explicitly authorized by the admin.
4. **Sequential Service Numbers (>= 1324)**: `counters/services` may only initialize at `1324` or increment monotonically by `+1`. Service orders must reference `serviceNumber >= 1324`.
5. **Immutable Quote Price Snapshots**: Once a `Quote` is created, clients cannot alter line items, `total`, or `urgentSurcharge`; they may only submit an accept/reject decision while `status == 'enviada'`.
6. **Appointment Non-Overlap & Blocked Slots**: Each active appointment locks a deterministic slot document ID (`YYYY-MM-DD_HHMM`) and cannot be overwritten by another client.
7. **Server-Side Conformity Lock**: Clients cannot self-mark `paymentStatus == 'pagado'` or `status == 'Servicio cerrado'`; they may only submit `warrantyAcceptedByClient == true` on their own service when ready for conformity.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Admin Email Spoof (`email_verified: false`)**: Request with `email: 'joelmedinaglez3@gmail.com'` and `email_verified: false` reading `/expenses`. Expected: `PERMISSION_DENIED`.
2. **Cross-Client Service Snooping**: Client B (`uid_b`) attempting `get` or `list` on `/services` belonging to `uid_a`. Expected: `PERMISSION_DENIED`.
3. **Ghost Field Shadow Update**: Client updating own `/clients/{uid}` with extra field `{ isAdmin: true }` or `{ role: 'admin' }`. Expected: `PERMISSION_DENIED`.
4. **Premium Badge Escalation / Price Tampering on Quote**: Client updating `/quotes/{quoteId}` `total` from `1500` to `1`. Expected: `PERMISSION_DENIED`.
5. **Hidden Photo Access**: Client reading `/services/{serviceId}/photos/{photoId}` where `visibleToClient == false`. Expected: `PERMISSION_DENIED`.
6. **Counter Tampering**: Client attempting to reset `counters/services` `lastNumber` from `1330` back to `100`. Expected: `PERMISSION_DENIED`.
7. **Unauthorized Expense Read**: Signed-in client reading `/expenses/{expenseId}`. Expected: `PERMISSION_DENIED`.
8. **ID Poisoning (1.5KB Document ID)**: Write to `/machines/{1500_char_id}` exceeding 128 chars or containing invalid symbols. Expected: `PERMISSION_DENIED`.
9. **Payment Self-Approval**: Client updating `/services/{serviceId}` setting `paymentStatus: 'pagado'`. Expected: `PERMISSION_DENIED`.
10. **Blanket Unfiltered List Query**: Client running `getDocs(collection(db, 'services'))` without `where('ownerUid', '==', uid)`. Expected: `PERMISSION_DENIED`.
11. **Double-Booking Slot Overwrite**: Client B attempting `create` on `/appointments/2026-12-20_1000` already occupied by Client A. Expected: `PERMISSION_DENIED`.
12. **Catalog Price Manipulation**: Client attempting to update `/catalogItems/{itemId}` `price` to `0`. Expected: `PERMISSION_DENIED`.
