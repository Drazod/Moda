ALTER TABLE `Transaction`
 ADD COLUMN `fulfillmentPolicyVersion` INTEGER NOT NULL DEFAULT 0,
 ADD COLUMN `paymentStatus` VARCHAR(24) NOT NULL DEFAULT 'UNKNOWN',
 ADD COLUMN `paidAt` DATETIME(3) NULL,
 ADD COLUMN `pickupDeadline` DATETIME(3) NULL,
 ADD COLUMN `cancellationRequestedAt` DATETIME(3) NULL,
 ADD COLUMN `cancellationReason` VARCHAR(1024) NULL,
 ADD COLUMN `cancellationSettlementPending` BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE `Shipping` MODIFY `State` ENUM('ORDERED','PENDING','SHIPPING','COMPLETE','PREPARING','AWAITING_PICKUP','CANCELLATION_REQUESTED','CANCELLED','UNSUPPORTED') NOT NULL DEFAULT 'PENDING';
ALTER TABLE `Cart` MODIFY `state` ENUM('ORDERED','PENDING','SHIPPING','COMPLETE','PREPARING','AWAITING_PICKUP','CANCELLATION_REQUESTED','CANCELLED','UNSUPPORTED') NOT NULL DEFAULT 'PENDING';
-- Preserve old mixed orders and unknown COD collections; only verified payments establish Paid.
UPDATE `Transaction` t JOIN `VnpayPayment` p ON p.transactionId=t.id AND p.status='SUCCEEDED'
 SET t.paymentStatus='PAID', t.paidAt=p.updatedAt;
UPDATE `Transaction` SET paymentStatus='PAYMENT_DUE' WHERE UPPER(method)='COD';
