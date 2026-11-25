CREATE INDEX `Transaction_pickupDeadline_idx` ON `Transaction`(`pickupDeadline`);
-- Legacy delivery completion is not evidence of COD collection.
UPDATE `Transaction` t SET paymentStatus='UNKNOWN'
 WHERE fulfillmentPolicyVersion=0 AND UPPER(method)='COD'
 AND EXISTS (SELECT 1 FROM `TransactionDetail` d JOIN `Shipping` s ON s.transactionDetailId=d.id WHERE d.transactionId=t.id AND s.State='COMPLETE');
