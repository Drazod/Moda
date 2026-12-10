ALTER TABLE `C2CListing` ADD COLUMN `pointsPrice` BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE `C2CTrade` ADD COLUMN `reservationExpiresAt` DATETIME(3) NULL,
  ADD INDEX `C2CTrade_status_reservationExpiresAt_idx` (`status`, `reservationExpiresAt`);
ALTER TABLE `PointHistory` MODIFY `type` ENUM('EARNED_PAYMENT','RETURNED_REFUND','SPENT_PURCHASE','ADMIN_ADJUSTMENT','C2C_HOLD','C2C_RELEASE') NOT NULL;
