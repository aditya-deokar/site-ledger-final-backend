ALTER TABLE "Expense"
ALTER COLUMN "amount" TYPE DECIMAL(18, 2)
USING ROUND("amount"::numeric, 2);

ALTER TABLE "Customer"
ALTER COLUMN "sellingPrice" TYPE DECIMAL(18, 2)
USING ROUND("sellingPrice"::numeric, 2),
ALTER COLUMN "bookingAmount" TYPE DECIMAL(18, 2)
USING ROUND("bookingAmount"::numeric, 2);

ALTER TABLE "InvestorTransaction"
ALTER COLUMN "amount" TYPE DECIMAL(18, 2)
USING ROUND("amount"::numeric, 2);

ALTER TABLE "CompanyWithdrawal"
ALTER COLUMN "amount" TYPE DECIMAL(18, 2)
USING ROUND("amount"::numeric, 2);
