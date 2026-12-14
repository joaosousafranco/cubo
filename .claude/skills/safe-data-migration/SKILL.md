---
name: safe-data-migration
description: "Change a database schema or stored data without losing data or stopping the app: expand and contract in small steps, migrations tested up and down on realistic data, a backup and a rollback plan."
---

# Change data and schemas safely

Data is the one thing you cannot rebuild from the code. Every step must be reversible or backed up.

## 1. Know what you change

- Read the current schema, the migrations folder and how the project runs migrations.
- Find every reader and writer of the tables, columns or files involved: the code, scripts, reports, other services.
- Estimate the data size, and whether the change locks tables or rewrites rows.

## 2. Expand, migrate, contract

Never rename or drop in one step while the app runs. Split it:
1. **Expand** — add the new column, table or field, nullable or with a default. Old code still works.
2. **Write both** — the code writes to the old and the new place.
3. **Backfill** — copy existing data in batches small enough not to lock or time out. It can be stopped and run again safely.
4. **Read new** — switch reads to the new place. Check that the data matches.
5. **Contract** — stop writing the old place, then remove it in a later release.

Each step is its own migration and can ship on its own.

## 3. Write each migration

- One change per migration, with a clear name, in the project's migration tool.
- A down migration that restores the previous state. When one is impossible (data dropped), say so and require a backup.
- Never edit a migration that already ran anywhere; add a new one.
- On large tables, build indexes without blocking writes when the database allows it.

## 4. Test it

- Run up, down and up again on a copy with realistic data.
- Run the test suite at each step.
- Compare row counts and a sample of values before and after.

## 5. Before production

Prepare a backup and a tested restore, the order of release steps, how long each takes, how you will know it worked, and how to roll back. Destructive steps (drop, delete, truncate) need the user's explicit approval.

## Report

The steps and their migrations, the commands run and their results, the data checks, the rollback plan, and what needs the user's approval.
