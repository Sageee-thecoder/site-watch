-- Plan catalogue. These rows are the source of truth for entitlements;
-- the application never hardcodes plan limits.
insert into plans (id, name, price_cents, max_websites, min_interval_minutes, history_days, features, sort_order)
values
  ('free', 'Free', 0, 2, 30, 7, '{"clients": false, "statusPages": false, "pdfReports": false, "whiteLabel": false, "customBranding": false, "advancedNotifications": false}'::jsonb, 1),
  ('starter', 'Starter', 900, 10, 10, 30, '{"clients": false, "statusPages": false, "pdfReports": false, "whiteLabel": false, "customBranding": false, "advancedNotifications": false}'::jsonb, 2),
  ('professional', 'Professional', 1900, 30, 5, 90, '{"clients": true, "statusPages": true, "pdfReports": true, "whiteLabel": false, "customBranding": false, "advancedNotifications": false}'::jsonb, 3),
  ('agency', 'Agency', 4900, 100, 1, 365, '{"clients": true, "statusPages": true, "pdfReports": true, "whiteLabel": true, "customBranding": true, "advancedNotifications": true}'::jsonb, 4)
on conflict (id) do nothing;
