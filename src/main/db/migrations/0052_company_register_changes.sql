-- The register is read on every step of every team and rebuilt only when a record it is built from changes. These
-- triggers note which team's records changed, on each table the register reads, and the joins the owner makes; the
-- next read rebuilds those teams' entries and clears the note. A read of an unchanged register writes nothing.
-- Additive: a new table and new triggers. No existing row or table is changed.
CREATE TABLE company_register_dirty (
  company_id TEXT PRIMARY KEY
);
CREATE TRIGGER company_register_dirty_gmao_clients_insert AFTER INSERT ON gmao_clients BEGIN INSERT OR IGNORE INTO company_register_dirty (company_id) VALUES (NEW.company_id); END;
CREATE TRIGGER company_register_dirty_gmao_clients_update AFTER UPDATE ON gmao_clients BEGIN INSERT OR IGNORE INTO company_register_dirty (company_id) VALUES (NEW.company_id); INSERT OR IGNORE INTO company_register_dirty (company_id) VALUES (OLD.company_id); END;
CREATE TRIGGER company_register_dirty_gmao_clients_delete AFTER DELETE ON gmao_clients BEGIN INSERT OR IGNORE INTO company_register_dirty (company_id) VALUES (OLD.company_id); END;
CREATE TRIGGER company_register_dirty_gmao_sites_insert AFTER INSERT ON gmao_sites BEGIN INSERT OR IGNORE INTO company_register_dirty (company_id) VALUES (NEW.company_id); END;
CREATE TRIGGER company_register_dirty_gmao_sites_update AFTER UPDATE ON gmao_sites BEGIN INSERT OR IGNORE INTO company_register_dirty (company_id) VALUES (NEW.company_id); INSERT OR IGNORE INTO company_register_dirty (company_id) VALUES (OLD.company_id); END;
CREATE TRIGGER company_register_dirty_gmao_sites_delete AFTER DELETE ON gmao_sites BEGIN INSERT OR IGNORE INTO company_register_dirty (company_id) VALUES (OLD.company_id); END;
CREATE TRIGGER company_register_dirty_gmao_contracts_insert AFTER INSERT ON gmao_contracts BEGIN INSERT OR IGNORE INTO company_register_dirty (company_id) VALUES (NEW.company_id); END;
CREATE TRIGGER company_register_dirty_gmao_contracts_update AFTER UPDATE ON gmao_contracts BEGIN INSERT OR IGNORE INTO company_register_dirty (company_id) VALUES (NEW.company_id); INSERT OR IGNORE INTO company_register_dirty (company_id) VALUES (OLD.company_id); END;
CREATE TRIGGER company_register_dirty_gmao_contracts_delete AFTER DELETE ON gmao_contracts BEGIN INSERT OR IGNORE INTO company_register_dirty (company_id) VALUES (OLD.company_id); END;
CREATE TRIGGER company_register_dirty_gmao_service_contracts_insert AFTER INSERT ON gmao_service_contracts BEGIN INSERT OR IGNORE INTO company_register_dirty (company_id) VALUES (NEW.company_id); END;
CREATE TRIGGER company_register_dirty_gmao_service_contracts_update AFTER UPDATE ON gmao_service_contracts BEGIN INSERT OR IGNORE INTO company_register_dirty (company_id) VALUES (NEW.company_id); INSERT OR IGNORE INTO company_register_dirty (company_id) VALUES (OLD.company_id); END;
CREATE TRIGGER company_register_dirty_gmao_service_contracts_delete AFTER DELETE ON gmao_service_contracts BEGIN INSERT OR IGNORE INTO company_register_dirty (company_id) VALUES (OLD.company_id); END;
CREATE TRIGGER company_register_dirty_company_billing_profiles_insert AFTER INSERT ON company_billing_profiles BEGIN INSERT OR IGNORE INTO company_register_dirty (company_id) VALUES (NEW.company_id); END;
CREATE TRIGGER company_register_dirty_company_billing_profiles_update AFTER UPDATE ON company_billing_profiles BEGIN INSERT OR IGNORE INTO company_register_dirty (company_id) VALUES (NEW.company_id); INSERT OR IGNORE INTO company_register_dirty (company_id) VALUES (OLD.company_id); END;
CREATE TRIGGER company_register_dirty_company_billing_profiles_delete AFTER DELETE ON company_billing_profiles BEGIN INSERT OR IGNORE INTO company_register_dirty (company_id) VALUES (OLD.company_id); END;
CREATE TRIGGER company_register_dirty_purchasing_records_insert AFTER INSERT ON purchasing_records BEGIN INSERT OR IGNORE INTO company_register_dirty (company_id) VALUES (NEW.company_id); END;
CREATE TRIGGER company_register_dirty_purchasing_records_update AFTER UPDATE ON purchasing_records BEGIN INSERT OR IGNORE INTO company_register_dirty (company_id) VALUES (NEW.company_id); INSERT OR IGNORE INTO company_register_dirty (company_id) VALUES (OLD.company_id); END;
CREATE TRIGGER company_register_dirty_purchasing_records_delete AFTER DELETE ON purchasing_records BEGIN INSERT OR IGNORE INTO company_register_dirty (company_id) VALUES (OLD.company_id); END;
CREATE TRIGGER company_register_dirty_purchasing_settings_insert AFTER INSERT ON purchasing_settings BEGIN INSERT OR IGNORE INTO company_register_dirty (company_id) VALUES (NEW.company_id); END;
CREATE TRIGGER company_register_dirty_purchasing_settings_update AFTER UPDATE ON purchasing_settings BEGIN INSERT OR IGNORE INTO company_register_dirty (company_id) VALUES (NEW.company_id); INSERT OR IGNORE INTO company_register_dirty (company_id) VALUES (OLD.company_id); END;
CREATE TRIGGER company_register_dirty_purchasing_settings_delete AFTER DELETE ON purchasing_settings BEGIN INSERT OR IGNORE INTO company_register_dirty (company_id) VALUES (OLD.company_id); END;
CREATE TRIGGER company_register_dirty_joins_insert AFTER INSERT ON company_register_joins BEGIN INSERT OR IGNORE INTO company_register_dirty (company_id) VALUES (NEW.team_id); INSERT OR IGNORE INTO company_register_dirty (company_id) VALUES (NEW.other_id); END;
CREATE TRIGGER company_register_dirty_joins_delete AFTER DELETE ON company_register_joins BEGIN INSERT OR IGNORE INTO company_register_dirty (company_id) VALUES (OLD.team_id); INSERT OR IGNORE INTO company_register_dirty (company_id) VALUES (OLD.other_id); END;
