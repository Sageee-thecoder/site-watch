-- Store generated report PDFs in the database so API and worker instances
-- (which have separate filesystems) can share them.
alter table reports add column if not exists file_data bytea;
