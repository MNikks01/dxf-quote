-- 20,000 quotes for the newest API key's shop, 500 of them accepted. Its price book must be saved first.
WITH shop AS (
  UPDATE shops SET next_number = 20001
  WHERE api_key_id = (SELECT max(id) FROM api_keys)
  RETURNING api_key_id
)
INSERT INTO quotes (api_key_id, number, status, file_name, dxf, problems, notes, material, thickness_mm, quantity,
                    price, steps, machine_minutes, valid_until, ready_by, accepted_at)
SELECT api_key_id, n, CASE WHEN n % 40 = 0 THEN 'accepted' ELSE 'priced' END, 'part-' || n || '.dxf', repeat('0', 20000),
       '[]', '[]', 'Mild steel', 3, 10,
       '{"currency":"INR","unit":10000,"subtotal":100000,"taxName":"GST","taxPercent":18,"tax":18000,"total":118000}',
       '[]', 1, current_date + 14, CASE WHEN n % 40 = 0 THEN current_date + 3 END,
       CASE WHEN n % 40 = 0 THEN now() END
FROM shop, generate_series(1, 20000) n;
ANALYZE quotes;
