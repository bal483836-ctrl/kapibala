-- Learning tree commercialization: quizzes + spaced repetition (SM-2)

-- ===== LearnNodeQuiz: AI-generated assessment per node =====

CREATE TABLE IF NOT EXISTS "LearnNodeQuiz" (
  "id"          TEXT         NOT NULL,
  "nodeId"      TEXT         NOT NULL UNIQUE,
  "questions"   JSONB        NOT NULL, -- [{ id, prompt, choices: string[], correctIndex, explanation? }]
  "passScore"   INTEGER      NOT NULL DEFAULT 70, -- 0-100, % correct required to pass
  "generatedBy" TEXT,                   -- 'ai' | 'manual'
  "model"       TEXT,                   -- which AI model produced it
  "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LearnNodeQuiz_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "LearnNodeQuiz"
  ADD CONSTRAINT "LearnNodeQuiz_nodeId_fkey"
  FOREIGN KEY ("nodeId") REFERENCES "LearnNode"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ===== LearnQuizAttempt: every attempt is auditable =====

CREATE TABLE IF NOT EXISTS "LearnQuizAttempt" (
  "id"        TEXT         NOT NULL,
  "userId"    TEXT         NOT NULL,
  "quizId"    TEXT         NOT NULL,
  "nodeId"    TEXT         NOT NULL,
  "answers"   JSONB        NOT NULL, -- [{ questionId, selectedIndex }]
  "score"     INTEGER      NOT NULL, -- 0-100
  "passed"    BOOLEAN      NOT NULL DEFAULT false,
  "durationMs" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LearnQuizAttempt_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "LearnQuizAttempt_userId_nodeId_idx"
  ON "LearnQuizAttempt"("userId", "nodeId");
CREATE INDEX IF NOT EXISTS "LearnQuizAttempt_userId_createdAt_idx"
  ON "LearnQuizAttempt"("userId", "createdAt" DESC);

ALTER TABLE "LearnQuizAttempt"
  ADD CONSTRAINT "LearnQuizAttempt_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "LearnQuizAttempt"
  ADD CONSTRAINT "LearnQuizAttempt_quizId_fkey"
  FOREIGN KEY ("quizId") REFERENCES "LearnNodeQuiz"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "LearnQuizAttempt"
  ADD CONSTRAINT "LearnQuizAttempt_nodeId_fkey"
  FOREIGN KEY ("nodeId") REFERENCES "LearnNode"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ===== Spaced repetition fields on LearnProgress (SM-2 algorithm) =====

ALTER TABLE "LearnProgress"
  ADD COLUMN IF NOT EXISTS "easeFactor"     DOUBLE PRECISION NOT NULL DEFAULT 2.5,
  ADD COLUMN IF NOT EXISTS "intervalDays"   INTEGER          NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "repetitions"    INTEGER          NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "nextReviewAt"   TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "lastQuizScore"  INTEGER;

CREATE INDEX IF NOT EXISTS "LearnProgress_userId_nextReviewAt_idx"
  ON "LearnProgress"("userId", "nextReviewAt");
