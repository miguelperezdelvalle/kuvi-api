CREATE TABLE "ClinicalHistoryBackup" (
  "userId" TEXT NOT NULL, "backupId" TEXT NOT NULL, "content" BYTEA NOT NULL,
  "sha256" TEXT NOT NULL, "sizeBytes" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ClinicalHistoryBackup_pkey" PRIMARY KEY ("userId", "backupId"),
  CONSTRAINT "ClinicalHistoryBackup_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ClinicalHistoryBackup_size_check" CHECK ("sizeBytes" > 0 AND "sizeBytes" <= 3145728 AND octet_length("content") = "sizeBytes"),
  CONSTRAINT "ClinicalHistoryBackup_hash_check" CHECK ("sha256" ~ '^[a-f0-9]{64}$')
);
