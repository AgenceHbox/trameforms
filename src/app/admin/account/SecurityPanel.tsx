"use client";

import { useActionState, useState, useTransition } from "react";
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "@/lib/auth/credentials";
import { changePassword, revokeOtherSessions, revokeSession, type AccountState } from "./actions";
import StateAlert from "./StateAlert";

// Dates déjà mises en forme par le serveur (pas d'écart de fuseau entre serveur et navigateur).
export type SessionRow = { id: string; createdAt: string; lastSeenAt: string; expiresAt: string; current: boolean };

export default function SecurityPanel({ sessions }: { sessions: SessionRow[] }) {
  const [passwordState, passwordAction, passwordPending] = useActionState<AccountState, FormData>(changePassword, undefined);
  const [sessionState, setSessionState] = useState<AccountState>();
  const [revokePending, startRevoke] = useTransition();
  const others = sessions.filter((session) => !session.current).length;

  function run(revoke: () => Promise<AccountState>): void {
    startRevoke(async () => setSessionState(await revoke()));
  }

  return (
    <>
      <div className="tf-card-admin">
        <h3>Changer de mot de passe</h3>
        <form action={passwordAction} className="tf-account-form">
          <StateAlert state={passwordState} />
          <div className="tf-field">
            <label htmlFor="password-current">Mot de passe actuel</label>
            <input
              className="tf-input"
              id="password-current"
              name="currentPassword"
              type="password"
              autoComplete="current-password"
              required
            />
          </div>
          <div className="tf-field">
            <label htmlFor="password-new">Nouveau mot de passe</label>
            <input
              className="tf-input"
              id="password-new"
              name="newPassword"
              type="password"
              autoComplete="new-password"
              minLength={MIN_PASSWORD_LENGTH}
              maxLength={MAX_PASSWORD_LENGTH}
              aria-describedby="password-new-help"
              required
            />
            <p className="tf-help" id="password-new-help">
              {MIN_PASSWORD_LENGTH} caractères au moins. Vos autres sessions seront déconnectées.
            </p>
          </div>
          <div className="tf-field">
            <label htmlFor="password-confirm">Confirmer le nouveau mot de passe</label>
            <input
              className="tf-input"
              id="password-confirm"
              name="confirmPassword"
              type="password"
              autoComplete="new-password"
              maxLength={MAX_PASSWORD_LENGTH}
              required
            />
          </div>
          <button className="tf-btn" type="submit" disabled={passwordPending}>
            {passwordPending ? "Enregistrement…" : "Changer le mot de passe"}
          </button>
        </form>
      </div>

      <div className="tf-card-admin">
        <h3>Sessions ouvertes</h3>
        <StateAlert state={sessionState} />
        <div className="tf-table-wrap">
          <table>
            <thead>
              <tr>
                <th scope="col">Connexion</th>
                <th scope="col">Dernière activité</th>
                <th scope="col">Expire au plus tard</th>
                <th scope="col">
                  <span className="tf-sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {sessions.map((session) => (
                <tr key={session.id}>
                  <td>{session.createdAt}</td>
                  <td>{session.lastSeenAt}</td>
                  <td>{session.expiresAt}</td>
                  <td>
                    {session.current ? (
                      <span className="tf-badge tf-badge-published">cette session</span>
                    ) : (
                      <button
                        type="button"
                        className="tf-btn tf-btn-danger"
                        disabled={revokePending}
                        onClick={() => run(() => revokeSession(session.id))}
                      >
                        Déconnecter<span className="tf-sr-only"> la session du {session.createdAt}</span>
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {others > 1 && (
          <p className="tf-card-foot">
            <button type="button" className="tf-btn tf-btn-danger" disabled={revokePending} onClick={() => run(revokeOtherSessions)}>
              Déconnecter toutes les autres sessions
            </button>
          </p>
        )}
      </div>
    </>
  );
}
