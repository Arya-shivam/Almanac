-- Add Antigravity CLI (`agy`) as a local AI provider option (idempotent).
ALTER TYPE "AiProvider" ADD VALUE IF NOT EXISTS 'ANTIGRAVITY';
