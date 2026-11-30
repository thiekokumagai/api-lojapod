-- AlterTable
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "referralCodeUsed" TEXT;
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "referralDiscount" DECIMAL(10,2) NOT NULL DEFAULT 0.00;
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "referralCreditUsed" DECIMAL(10,2) NOT NULL DEFAULT 0.00;

-- CreateTable
CREATE TABLE IF NOT EXISTS "referral_programs" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT false,
    "referredDiscountType" TEXT NOT NULL DEFAULT 'FIXED',
    "referredDiscountValue" DECIMAL(10,2) NOT NULL DEFAULT 10.00,
    "referrerRewardValue" DECIMAL(10,2) NOT NULL DEFAULT 10.00,
    "minOrderValue" DECIMAL(10,2) NOT NULL DEFAULT 0.00,
    "maxRewardsPerMonth" INTEGER NOT NULL DEFAULT 20,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "referral_programs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "referral_codes" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "customerPhone" TEXT NOT NULL,
    "customerId" TEXT,
    "creditBalance" DECIMAL(10,2) NOT NULL DEFAULT 0.00,
    "totalReferrals" INTEGER NOT NULL DEFAULT 0,
    "totalEarned" DECIMAL(10,2) NOT NULL DEFAULT 0.00,
    "totalUsed" DECIMAL(10,2) NOT NULL DEFAULT 0.00,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "referral_codes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "referrals" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "referralCodeId" TEXT NOT NULL,
    "referrerPhone" TEXT NOT NULL,
    "referredPhone" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "referredDiscountApplied" DECIMAL(10,2) NOT NULL DEFAULT 0.00,
    "referrerRewardAmount" DECIMAL(10,2) NOT NULL DEFAULT 0.00,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "rewardedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "referrals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "referral_credit_transactions" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "referralCodeId" TEXT NOT NULL,
    "orderId" TEXT,
    "type" TEXT NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,
    "description" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "referral_credit_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "referral_programs_storeId_key" ON "referral_programs"("storeId");
CREATE UNIQUE INDEX IF NOT EXISTS "referral_codes_storeId_code_key" ON "referral_codes"("storeId", "code");
CREATE UNIQUE INDEX IF NOT EXISTS "referral_codes_storeId_customerPhone_key" ON "referral_codes"("storeId", "customerPhone");
CREATE INDEX IF NOT EXISTS "referral_codes_storeId_customerPhone_idx" ON "referral_codes"("storeId", "customerPhone");
CREATE UNIQUE INDEX IF NOT EXISTS "referrals_orderId_key" ON "referrals"("orderId");
CREATE INDEX IF NOT EXISTS "referrals_storeId_status_idx" ON "referrals"("storeId", "status");
CREATE INDEX IF NOT EXISTS "referrals_storeId_referredPhone_idx" ON "referrals"("storeId", "referredPhone");
CREATE INDEX IF NOT EXISTS "referrals_storeId_referralCodeId_createdAt_idx" ON "referrals"("storeId", "referralCodeId", "createdAt");
CREATE INDEX IF NOT EXISTS "referral_credit_transactions_storeId_referralCodeId_idx" ON "referral_credit_transactions"("storeId", "referralCodeId");
CREATE INDEX IF NOT EXISTS "referral_credit_transactions_storeId_orderId_idx" ON "referral_credit_transactions"("storeId", "orderId");

-- AddForeignKey
ALTER TABLE "referral_programs" ADD CONSTRAINT "referral_programs_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "referral_codes" ADD CONSTRAINT "referral_codes_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "referrals" ADD CONSTRAINT "referrals_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "referrals" ADD CONSTRAINT "referrals_referralCodeId_fkey" FOREIGN KEY ("referralCodeId") REFERENCES "referral_codes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "referrals" ADD CONSTRAINT "referrals_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "referral_credit_transactions" ADD CONSTRAINT "referral_credit_transactions_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "referral_credit_transactions" ADD CONSTRAINT "referral_credit_transactions_referralCodeId_fkey" FOREIGN KEY ("referralCodeId") REFERENCES "referral_codes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
