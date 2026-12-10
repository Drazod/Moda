ALTER TABLE `Clothes` ADD COLUMN `sku` VARCHAR(80) NULL;
CREATE UNIQUE INDEX `Clothes_sku_key` ON `Clothes`(`sku`);
