-- Expand searchable options with common student, academic, and career skills.
-- Catalog names remain centrally managed; case-insensitive duplicates are ignored.
INSERT INTO public.skills (name)
VALUES
  -- Computer science foundations
  ('Algorithms'), ('Computer Architecture'), ('Computer Graphics'),
  ('Computer Networks'), ('Computer Science'), ('Data Structures'),
  ('Data Structures and Algorithms (DSA)'), ('Database Management Systems'),
  ('Distributed Systems'), ('Operating System'), ('Operating Systems'),
  ('Object-Oriented Programming (OOP)'), ('Software Developer'),
  ('Software Development'), ('Software Engineering'), ('System Design'),
  ('Theory of Computation'),
  -- Programming and scripting
  ('Bash'), ('Dart'), ('Haskell'), ('MATLAB'), ('Perl'), ('PowerShell'),
  ('Shell Scripting'), ('Visual Basic .NET'),
  -- Web, mobile, and application frameworks
  ('Astro'), ('Bootstrap'), ('Flutter'), ('jQuery'), ('Laravel'),
  ('Material UI'), ('Nuxt.js'), ('Redux'), ('Spring Framework'),
  ('Webpack'), ('WordPress'),
  -- Backend, architecture, and integration
  ('API Development'), ('API Integration'), ('Authentication'),
  ('Authorization'), ('Event-Driven Architecture'), ('gRPC'),
  ('Message Queues'), ('OAuth 2.0'), ('Serverless Architecture'),
  ('Service-Oriented Architecture'),
  -- Databases, data platforms, and analytics
  ('Apache Hadoop'), ('Apache Spark'), ('ETL'), ('Data Cleaning'),
  ('Data Modeling'), ('Data Mining'), ('Data Warehousing'), ('dbt'),
  ('Google Analytics'), ('Looker'), ('Microsoft SQL Server'),
  ('Oracle Database'), ('PL/SQL'), ('Snowflake'), ('SPSS'),
  -- AI and applied computing
  ('Artificial Intelligence'), ('Computer Vision'), ('Large Language Models'),
  ('MLOps'), ('Prompt Engineering'), ('Reinforcement Learning'),
  ('Robotics'), ('Time Series Analysis'),
  -- Cloud platforms and operations
  ('Amazon EC2'), ('Amazon S3'), ('Cloud Computing'), ('Cloud Security'),
  ('Containerization'), ('Helm'), ('Networking'), ('Site Reliability Engineering'),
  ('System Administration'), ('Virtualization'),
  -- Testing and delivery
  ('End-to-End Testing'), ('Integration Testing'), ('Load Testing'),
  ('Manual Testing'), ('Performance Testing'), ('Regression Testing'),
  ('Test-Driven Development (TDD)'), ('Usability Testing'),
  -- Security and privacy
  ('Cryptography'), ('Ethical Hacking'), ('Identity and Access Management'),
  ('Information Security'), ('Network Security'), ('Penetration Testing'),
  ('Privacy Engineering'), ('Threat Modeling'),
  -- Design and product
  ('Design Systems'), ('Interaction Design'), ('Product Design'),
  ('Product Strategy'), ('Usability'), ('Visual Design'),
  -- Business, finance, and operations
  ('Accounting'), ('Business Analysis'), ('Business Development'),
  ('Business Strategy'), ('Content Marketing'), ('Digital Marketing'),
  ('Financial Analysis'), ('Financial Modeling'), ('Human Resources'),
  ('Market Research'), ('Marketing'), ('Operations Management'),
  ('Sales'), ('Search Engine Optimization (SEO)'), ('Social Media Marketing'),
  ('Supply Chain Management'),
  -- Science, engineering, and health disciplines
  ('Anatomy'), ('Biochemistry'), ('Biology'), ('Biomedical Engineering'),
  ('Biotechnology'), ('Chemistry'), ('Civil Engineering'), ('Clinical Research'),
  ('Electrical Engineering'), ('Electronics'), ('Environmental Science'),
  ('Genetics'), ('Healthcare'), ('Laboratory Skills'), ('Life Sciences'),
  ('Mathematics'), ('Mechanical Engineering'), ('Microbiology'), ('Physics'),
  ('Research Methodology'),
  -- Communication and workplace skills
  ('Active Listening'), ('Collaboration'), ('Conflict Resolution'),
  ('Creativity'), ('Decision Making'), ('Emotional Intelligence'),
  ('Interpersonal Skills'), ('Mentoring'), ('Negotiation'),
  ('Organization'), ('Public Speaking'), ('Stakeholder Management'),
  ('Strategic Thinking'), ('Written Communication')
ON CONFLICT (lower(btrim(name))) DO NOTHING;
