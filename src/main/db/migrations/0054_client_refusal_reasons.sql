-- Review 25: refusing what a client sent from its page (a request, or its agreement to a quote) keeps the owner's
-- reason with the decision. Additive: one column on each table, empty on rows decided before.
ALTER TABLE gmao_client_requests ADD COLUMN reason TEXT;
ALTER TABLE gmao_client_quote_approvals ADD COLUMN reason TEXT;
