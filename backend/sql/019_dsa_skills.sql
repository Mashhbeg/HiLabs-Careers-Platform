-- Add common computer science fundamentals to the student skills catalog.
INSERT INTO public.skills (name)
VALUES
  ('Data Structures and Algorithms (DSA)'),
  ('Data Structures'),
  ('Algorithms')
ON CONFLICT (lower(btrim(name))) DO NOTHING;
