-- Baseline student-facing skills catalog.
-- Skill names are deliberately broad, searchable and independent of demo users.
-- Additional skills can still be added by authorized HR admins through the API.

INSERT INTO public.skills (name)
VALUES
  -- Programming languages
  ('C'), ('C++'), ('C#'), ('Go'), ('Java'), ('JavaScript'), ('Kotlin'),
  ('PHP'), ('Python'), ('R'), ('Ruby'), ('Rust'), ('Scala'), ('Swift'),
  ('TypeScript'),
  -- Web and frontend
  ('Accessibility (a11y)'), ('Angular'), ('CSS'), ('D3.js'), ('HTML'),
  ('Next.js'), ('React'), ('React Native'), ('Responsive Web Design'),
  ('Sass'), ('Svelte'), ('Tailwind CSS'), ('Vue.js'), ('Web Performance'),
  -- Backend and APIs
  ('ASP.NET Core'), ('Django'), ('Express.js'), ('FastAPI'), ('GraphQL'),
  ('Java Spring Boot'), ('NestJS'), ('Node.js'), ('REST API Design'),
  ('Ruby on Rails'), ('WebSockets'),
  -- Databases and data stores
  ('Amazon DynamoDB'), ('Elasticsearch'), ('Firebase'), ('MongoDB'),
  ('MySQL'), ('PostgreSQL'), ('Redis'), ('SQLite'), ('SQL'),
  -- Data, analytics, and AI
  ('A/B Testing'), ('Apache Airflow'), ('Apache Kafka'), ('Business Intelligence'),
  ('Data Analysis'), ('Data Engineering'), ('Data Visualization'),
  ('Deep Learning'), ('Excel'), ('Generative AI'), ('Jupyter'), ('Machine Learning'),
  ('Natural Language Processing'), ('NumPy'), ('Pandas'), ('Power BI'),
  ('Predictive Modeling'), ('PyTorch'), ('Statistics'), ('Tableau'),
  ('TensorFlow'),
  -- Cloud, DevOps, and infrastructure
  ('Amazon Web Services (AWS)'), ('Ansible'), ('Azure'), ('CI/CD'), ('Cloudflare'),
  ('Docker'), ('GitHub Actions'), ('Google Cloud Platform (GCP)'),
  ('Infrastructure as Code'), ('Jenkins'), ('Kubernetes'), ('Linux'),
  ('Microservices'), ('Monitoring and Observability'), ('Nginx'), ('Terraform'),
  -- Testing and quality
  ('API Testing'), ('Cypress'), ('Jest'), ('Playwright'), ('Postman'),
  ('Quality Assurance'), ('Selenium'), ('Software Testing'), ('Test Automation'),
  ('Unit Testing'),
  -- Security
  ('Application Security'), ('Authentication and Authorization'),
  ('Cybersecurity'), ('OWASP Top 10'), ('Secure Coding'),
  -- Product, design, and collaboration tools
  ('Agile / Scrum'), ('Figma'), ('Git'), ('Jira'), ('Prototyping'),
  ('Product Management'), ('UI Design'), ('UX Research'), ('User Interface Design'),
  ('User Experience Design'), ('Wireframing'),
  -- Business and professional skills
  ('Adaptability'), ('Analytical Thinking'), ('Communication'),
  ('Critical Thinking'), ('Customer Support'), ('Documentation'),
  ('Leadership'), ('Microsoft Office'), ('Presentation Skills'),
  ('Problem Solving'), ('Project Management'), ('Research'),
  ('Teamwork'), ('Technical Writing'), ('Time Management')
ON CONFLICT (lower(btrim(name))) DO NOTHING;
