export function Connect() {
  return (
    <section className="connect">
      <h1>See your SpareBank 1 accounts</h1>
      <p>
        Moneta reads your balances and transactions straight from the bank, and moves money only
        between your own accounts. You log in with BankID on SpareBank 1&apos;s own page; the login
        lasts two months and Moneta extends it each time it talks to the bank.
      </p>
      <a className="button" href="/api/sb1/login">
        Connect SpareBank 1
      </a>
    </section>
  );
}
