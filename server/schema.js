export const SCHEMA = [
  `create table if not exists users (
    id serial primary key, email text not null unique, name text not null, password text not null,
    role text not null default 'resident', created_at timestamptz not null default now())`,
  `create table if not exists sessions (
    token_hash text primary key, user_id integer not null references users(id) on delete cascade, expires_at timestamptz not null)`,
  `create table if not exists requests (
    id serial primary key, author_id integer not null references users(id) on delete cascade,
    type text not null, district text not null, title text not null, description text not null,
    priority text not null default 'normal', status text not null default 'open',
    assignee_id integer references users(id) on delete set null,
    created_at timestamptz not null default now(), updated_at timestamptz not null default now())`,
  `create table if not exists events (
    id serial primary key, request_id integer not null references requests(id) on delete cascade,
    user_id integer references users(id) on delete set null, kind text not null, body text not null,
    created_at timestamptz not null default now())`,
  `create table if not exists rate_limits (key text primary key, hits integer not null, reset_at timestamptz not null)`,
];
