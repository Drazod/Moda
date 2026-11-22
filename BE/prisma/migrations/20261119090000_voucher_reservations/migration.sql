ALTER TABLE `Coupon` ADD COLUMN `discountType` VARCHAR(16) NOT NULL DEFAULT 'PERCENT', ADD COLUMN `audience` VARCHAR(16) NOT NULL DEFAULT 'PUBLIC';
-- Normalize legacy fractional percentages once; new inputs are always 1..100.
UPDATE `Coupon` SET `discount` = `discount` * 100 WHERE `discount` > 0 AND `discount` < 1;
ALTER TABLE `Cart` ADD COLUMN `reservationExpiresAt` DATETIME(3) NULL;
ALTER TABLE `Transaction` ADD COLUMN `subtotal` INTEGER NULL, ADD COLUMN `voucherDiscount` INTEGER NULL, ADD COLUMN `pointsUsed` INTEGER NOT NULL DEFAULT 0;
CREATE TABLE `UserCoupon` (
 `id` INTEGER NOT NULL AUTO_INCREMENT, `userId` INTEGER NOT NULL, `couponId` INTEGER NOT NULL,
 `grantedUses` INTEGER NOT NULL DEFAULT 1, `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 UNIQUE INDEX `UserCoupon_userId_couponId_key` (`userId`,`couponId`), PRIMARY KEY (`id`),
 CONSTRAINT `UserCoupon_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User` (`id`),
 CONSTRAINT `UserCoupon_couponId_fkey` FOREIGN KEY (`couponId`) REFERENCES `Coupon` (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE `CouponRedemption` (
 `id` INTEGER NOT NULL AUTO_INCREMENT, `userId` INTEGER NOT NULL, `couponId` INTEGER NOT NULL,
 `status` VARCHAR(16) NOT NULL, `paymentRef` VARCHAR(100) NULL, `transactionId` INTEGER NULL,
 `subtotal` INTEGER NOT NULL, `discountAmount` INTEGER NOT NULL, `expiresAt` DATETIME(3) NOT NULL,
 `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), `updatedAt` DATETIME(3) NOT NULL,
 UNIQUE INDEX `CouponRedemption_userId_couponId_key` (`userId`,`couponId`),
 UNIQUE INDEX `CouponRedemption_paymentRef_key` (`paymentRef`), UNIQUE INDEX `CouponRedemption_transactionId_key` (`transactionId`),
 INDEX `CouponRedemption_status_expiresAt_idx` (`status`,`expiresAt`), PRIMARY KEY (`id`),
 CONSTRAINT `CouponRedemption_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User` (`id`),
 CONSTRAINT `CouponRedemption_couponId_fkey` FOREIGN KEY (`couponId`) REFERENCES `Coupon` (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE `StockReservation` (
 `id` INTEGER NOT NULL AUTO_INCREMENT, `cartId` INTEGER NOT NULL, `cartItemId` INTEGER NOT NULL,
 `stockId` INTEGER NOT NULL, `sizeId` INTEGER NOT NULL, `quantity` INTEGER NOT NULL,
 `status` VARCHAR(16) NOT NULL DEFAULT 'ACTIVE', `expiresAt` DATETIME(3) NOT NULL,
 `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), PRIMARY KEY (`id`),
 INDEX `StockReservation_stockId_status_idx` (`stockId`,`status`), INDEX `StockReservation_cartId_status_idx` (`cartId`,`status`),
 INDEX `StockReservation_status_expiresAt_idx` (`status`,`expiresAt`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
