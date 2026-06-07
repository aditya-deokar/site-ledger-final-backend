-- Performance indexes for hot read paths (vendor/site reports, activity feed,
-- investor + withdrawal lookups, per-entity payment aggregates).
-- IF NOT EXISTS keeps this safe to re-run / apply over a manually-indexed DB.

-- Expense: filtered by vendorId / siteId + isDeleted on nearly every read path.
CREATE INDEX IF NOT EXISTS "Expense_vendorId_isDeleted_idx" ON "Expense"("vendorId", "isDeleted");
CREATE INDEX IF NOT EXISTS "Expense_siteId_isDeleted_createdAt_idx" ON "Expense"("siteId", "isDeleted", "createdAt");

-- Investor: investor list + site report.
CREATE INDEX IF NOT EXISTS "Investor_companyId_isDeleted_idx" ON "Investor"("companyId", "isDeleted");
CREATE INDEX IF NOT EXISTS "Investor_siteId_type_isDeleted_idx" ON "Investor"("siteId", "type", "isDeleted");

-- InvestorTransaction: investor ledger summary joins by investorId.
CREATE INDEX IF NOT EXISTS "InvestorTransaction_investorId_isDeleted_idx" ON "InvestorTransaction"("investorId", "isDeleted");

-- CompanyWithdrawal: withdrawal lists + fund calculations.
CREATE INDEX IF NOT EXISTS "CompanyWithdrawal_companyId_isDeleted_idx" ON "CompanyWithdrawal"("companyId", "isDeleted");

-- Payment: activity feed (companyId ordered by postedAt) + per-entity paid-total aggregates.
CREATE INDEX IF NOT EXISTS "Payment_companyId_postedAt_idx" ON "Payment"("companyId", "postedAt");
CREATE INDEX IF NOT EXISTS "Payment_customerId_idx" ON "Payment"("customerId");
CREATE INDEX IF NOT EXISTS "Payment_expenseId_idx" ON "Payment"("expenseId");
