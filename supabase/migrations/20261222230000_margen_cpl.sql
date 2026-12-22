ALTER TABLE public.equilibrio_config ADD COLUMN IF NOT EXISTS margen_cpl numeric NOT NULL DEFAULT 20 CHECK (margen_cpl > 0);
