-- Read only. Compare with the final snapshot while writes are stopped.
-- Only counts, no manager identities, tokens, credentials or league contents.
SELECT
  (SELECT array_agg(version ORDER BY version) FROM howieszn.schema_migrations) AS versions,
  (SELECT count(*) FROM howieszn.leagues) AS leagues,
  (SELECT count(*) FROM howieszn.events) AS events,
  (SELECT count(*) FROM howieszn.command_receipts) AS command_receipts,
  (SELECT count(*) FROM howieszn.manager_access) AS manager_access,
  (SELECT count(*) FROM howieszn.commissioner_sessions) AS commissioner_sessions,
  (SELECT count(*) FROM howieszn.group_invites) AS group_invites;
