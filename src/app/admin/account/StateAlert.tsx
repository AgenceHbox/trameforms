import type { AccountState } from "./actions";

// Résultat d'une action du compte, annoncé aux technologies d'assistance.
export default function StateAlert({ state }: { state: AccountState }) {
  if (state?.error) {
    return (
      <p className="tf-alert" role="alert">
        {state.error}
      </p>
    );
  }
  if (state?.message) {
    return (
      <p className="tf-alert tf-alert-ok" role="status">
        {state.message}
      </p>
    );
  }
  return null;
}
