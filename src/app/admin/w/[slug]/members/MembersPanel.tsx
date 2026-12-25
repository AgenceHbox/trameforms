"use client";

import { frenchDateFormat } from "@/lib/date-format";
import { useActionState, useTransition } from "react";
import { changeMemberRole, inviteMember, removeMember, transferOwnership, type WorkspaceState } from "../../actions";

const ROLE_LABEL = { OWNER: "Propriétaire", ADMIN: "Administrateur", EDITOR: "Éditeur", VIEWER: "Lecture seule" } as const;

const dateFormat = frenchDateFormat({ dateStyle: "short" });

export default function MembersPanel({
  workspaceSlug,
  currentUserId,
  role,
  members,
  invitations,
}: {
  workspaceSlug: string;
  currentUserId: string;
  role: string;
  members: { userId: string; email: string; role: string }[];
  invitations: { email: string; role: string; expiresAt: Date }[];
}) {
  const [inviteState, inviteAction, invitePending] = useActionState<WorkspaceState, FormData>(
    inviteMember.bind(null, workspaceSlug),
    undefined,
  );
  const [pending, startTransition] = useTransition();
  const isOwner = role === "OWNER";

  return (
    <>
      <div className="tf-card-admin">
        <h2>Inviter un membre</h2>
        <form action={inviteAction}>
          {inviteState?.error && (
            <p className="tf-alert" role="alert">
              {inviteState.error}
            </p>
          )}
          {inviteState?.message && inviteState.link && (
            <p className="tf-alert tf-alert-ok" role="status">
              {inviteState.message} Lien d&rsquo;invitation à copier (pas d&rsquo;envoi réel) :{" "}
              <code className="tf-mono">{inviteState.link}</code>
            </p>
          )}
          <div className="tf-field">
            <label htmlFor="invite-email">Adresse e-mail</label>
            <input className="tf-input" id="invite-email" name="email" type="email" required />
          </div>
          <div className="tf-field">
            <label htmlFor="invite-role">Rôle</label>
            <select className="tf-input" id="invite-role" name="role" defaultValue="EDITOR">
              <option value="EDITOR">Éditeur</option>
              <option value="ADMIN">Administrateur</option>
              <option value="VIEWER">Lecture seule</option>
            </select>
          </div>
          <button className="tf-btn" type="submit" disabled={invitePending}>
            {invitePending ? "Création…" : "Créer l'invitation"}
          </button>
        </form>
        {invitations.length > 0 && (
          <>
            <h2>Invitations en attente</h2>
            <div className="tf-table-wrap">
              <table>
                <thead>
                  <tr>
                    <th scope="col">E-mail</th>
                    <th scope="col">Rôle</th>
                    <th scope="col">Expire le</th>
                  </tr>
                </thead>
                <tbody>
                  {invitations.map((inv) => (
                    <tr key={inv.email}>
                      <td>{inv.email}</td>
                      <td>{ROLE_LABEL[inv.role as keyof typeof ROLE_LABEL]}</td>
                      <td>{dateFormat.format(inv.expiresAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      <div className="tf-card-admin">
        <h2>Membres</h2>
        <div className="tf-table-wrap">
          <table>
            <thead>
              <tr>
                <th scope="col">E-mail</th>
                <th scope="col">Rôle</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {members.map((member) => (
                <tr key={member.userId}>
                  <td>{member.email}</td>
                  <td>{ROLE_LABEL[member.role as keyof typeof ROLE_LABEL]}</td>
                  <td>
                    {member.userId !== currentUserId && member.role !== "OWNER" && (
                      <div className="tf-row-actions">
                        <select
                          className="tf-input"
                          defaultValue={member.role}
                          aria-label={`Rôle de ${member.email}`}
                          onChange={(event) =>
                            startTransition(() => {
                              void changeMemberRole(workspaceSlug, member.userId, event.target.value as "ADMIN" | "EDITOR" | "VIEWER");
                            })
                          }
                          disabled={pending}
                        >
                          <option value="ADMIN">Administrateur</option>
                          <option value="EDITOR">Éditeur</option>
                          <option value="VIEWER">Lecture seule</option>
                        </select>
                        <button
                          type="button"
                          className="tf-btn tf-btn-danger"
                          disabled={pending}
                          onClick={() => startTransition(() => { void removeMember(workspaceSlug, member.userId); })}
                        >
                          Retirer<span className="tf-sr-only"> {member.email}</span>
                        </button>
                        {isOwner && (
                          <button
                            type="button"
                            className="tf-btn tf-btn-secondary"
                            disabled={pending}
                            onClick={() => {
                              if (window.confirm(`Transférer la propriété à ${member.email} ? Vous deviendrez administrateur.`)) {
                                startTransition(() => { void transferOwnership(workspaceSlug, member.userId); });
                              }
                            }}
                          >
                            Transférer la propriété
                          </button>
                        )}
                      </div>
                    )}
                    {member.userId === currentUserId && <span className="tf-muted">vous</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
