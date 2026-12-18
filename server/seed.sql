-- Demo only: a gate user, a manager user, and one test device, for
-- local development. gate@example.org / gatepass123,
-- manager@example.org / managerpass123, device 007 / token devtoken123.
-- Never load this into a real deployment.
INSERT INTO users (email, pw_hash, role, gate) VALUES
('gate@example.org', 'pbkdf2$100000$faa80e721f27eef8747814af50c35876$01d28b363ff1e1305f478e4ef399684a6a35ef34226b825a33ae5808b29c6148', 'gate', 'North'),
('manager@example.org', 'pbkdf2$100000$ef11146625c089bfd43070accd5f5d74$8a1670211f915ff2561e9382c4894c8d9955cb4070208a14f32ac5468dc5a164', 'manager', NULL);
INSERT INTO devices (id, kind, token_hash, status, created_at) VALUES
('007', 'device', 'b85ce5e992bf14df8b519b02172c13abe1c040e9d12ab4f135e16940973e47d3', 'active', '2027-01-01T00:00:00Z');
