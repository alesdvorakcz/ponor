import { parseFunctionSql, readMigrationFile } from '../testing/migrationSql';

/**
 * **File 14 counts the auth server's mails without standing in its way** (#14).
 *
 * The trigger runs inside the transaction that makes an account, on a table this project does not
 * own, so what makes it safe is a property of its text: it listens to the two stamps a sent mail
 * leaves and nothing else, catches whatever goes wrong, waits a second at most, and names neither
 * Vault nor the network. That it behaves so is shown on a throwaway Postgres (supabase/tests/mail.sql)
 * and was tried against Supabase's own auth server; this holds the SQL to it on every run.
 */

const sql = parseFunctionSql(readMigrationFile('20260902091300_mail.sql'));
const statements = sql.statements.map((statement) => statement.toLowerCase());

function fn(name: string) {
  const found = sql.functions.find((candidate) => candidate.name === name);
  if (!found) throw new Error(`No ${name} in file 14`);
  return found;
}

describe('the count of auth mails (#14)', () => {
  it('listens to the two stamps of a sent mail, when one is new, and to nothing else', () => {
    const triggers = statements.filter((statement) => /^create (or replace )?trigger\b/.test(statement));
    expect(triggers).toEqual([
      'create or replace trigger count_auth_mail after update of confirmation_sent_at, recovery_sent_at on auth.users for each row when ( ' +
        '(new.confirmation_sent_at is not null and new.confirmation_sent_at is distinct from old.confirmation_sent_at) or ' +
        '(new.recovery_sent_at is not null and new.recovery_sent_at is distinct from old.recovery_sent_at)) execute function public.count_auth_mail()',
    ]);
    // Only the owner of `auth.users` may drop one, and the SQL editor's role is not it.
    expect(statements.filter((statement) => statement.startsWith('drop '))).toEqual([]);
  });

  it('can neither fail the sign-up nor hold it up, and never reaches Vault or the network', () => {
    const count = fn('public.count_auth_mail');
    expect(count.body).toMatch(/^begin begin insert into public\.mail_days .*exception when others then raise warning .*end; return null; end;$/);
    expect(count.attributes).toContain("set lock_timeout = '1s'");
    expect(count.body).not.toMatch(/vault|net\.|send_/);
  });

  it('answers a guest yes or no, and opens nothing else', () => {
    expect(fn('public.mail_limit_reached').attributes).toMatch(/^returns boolean\b/);
    expect(statements.filter((statement) => statement.startsWith('grant '))).toEqual([
      'grant execute on function public.mail_limit_reached(text) to anon, authenticated',
    ]);
  });

  it('runs every function as its owner, with an empty search_path', () => {
    expect(sql.functions.map((declared) => declared.name)).toEqual([
      'public.mail_day_limit',
      'public.count_auth_mail',
      'public.mail_limit_reached',
      'public.send_mail_warning',
    ]);
    for (const declared of sql.functions) {
      expect(declared.attributes).toContain('security definer');
      expect(declared.attributes).toContain("set search_path = ''");
    }
  });

  it('writes no setting of its own, so pasting it again never puts a changed limit back', () => {
    expect(statements.filter((statement) => /^(insert|update|delete)\b/.test(statement))).toEqual([]);
  });

  it('marks the day as warned only when the mail was handed over', () => {
    expect(fn('public.send_mail_warning').body).toMatch(
      /if public\.send_admin_mail\(.*\) then update public\.mail_days set warned_at = now\(\), updated_at = now\(\) where day = v_day; end if;/,
    );
  });
});
