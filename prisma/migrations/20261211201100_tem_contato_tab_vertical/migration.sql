-- Corrige a regra de contato do trigger `company_set_tem_contato`.
-- Em literais E'...' do PostgreSQL, `\v` NÃO é escape válido: vira a letra "v". A versão de 20261020 usava
-- E' \t\n\r\f\v', então descartava a letra "v" nas pontas (telefone "v" contava como vazio) e NÃO descartava a tabulação
-- vertical (U+000B), ao contrário de `temContato()` em lib/leads/contact.ts (CONTACT_BLANK_CHARS). Aqui o conjunto usa
-- \u000b. As migrações anteriores NÃO foram editadas.
--
-- MUDANÇAS NA REGRA DE CONTATO: altere esta função E `temContato()` juntas, em migração nova
-- (CREATE OR REPLACE FUNCTION + backfill), e rode o teste de integração do trigger em scitec_test.
CREATE OR REPLACE FUNCTION "company_set_tem_contato"() RETURNS trigger AS $$
BEGIN
  NEW."temContato" := (
    btrim(COALESCE(NEW."telefone", ''), E' \t\n\r\f\u000b') <> ''
    OR btrim(COALESCE(NEW."whatsappOsm", ''), E' \t\n\r\f\u000b') <> ''
    OR btrim(COALESCE(NEW."instagramOsm", ''), E' \t\n\r\f\u000b') <> ''
    OR btrim(COALESCE(NEW."emailOsm", ''), E' \t\n\r\f\u000b') <> ''
    OR COALESCE(NEW."temWhatsapp", false)
    OR COALESCE(NEW."temInstagram", false)
  );
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
-- Recalcula as linhas existentes (a atribuição idempotente dispara o trigger; não altera dados).
UPDATE "Company" SET "telefone" = "telefone";
