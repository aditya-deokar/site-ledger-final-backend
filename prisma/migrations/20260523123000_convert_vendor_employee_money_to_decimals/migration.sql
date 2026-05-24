ALTER TABLE "Vendor"
ALTER COLUMN "openingBalanceAmount" TYPE DECIMAL(18, 2)
USING "openingBalanceAmount"::DECIMAL(18, 2);

ALTER TABLE "Employee"
ALTER COLUMN "salary" TYPE DECIMAL(18, 2)
USING "salary"::DECIMAL(18, 2);

ALTER TABLE "EmployeeTransaction"
ALTER COLUMN "amount" TYPE DECIMAL(18, 2)
USING "amount"::DECIMAL(18, 2);

ALTER TABLE "SalaryReminder"
ALTER COLUMN "salaryAmount" TYPE DECIMAL(18, 2)
USING "salaryAmount"::DECIMAL(18, 2);
