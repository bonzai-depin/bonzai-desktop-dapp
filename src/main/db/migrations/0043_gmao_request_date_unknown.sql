-- A register can list a visit without saying when it was asked for (a preventive round, most
-- often). The dossier then has no request date: the day of the import is when the line was filed
-- here, not when the client asked. The mark keeps that day out of what a client is shown.
ALTER TABLE gmao_work_orders ADD COLUMN request_date_unknown INTEGER NOT NULL DEFAULT 0;
