"use client";

import { Building2, LoaderCircle } from "lucide-react";
import { useEffect, useState } from "react";

type Organization = { id: string; name: string; slug: string; role: string };

export default function OrganizationSelector() {
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/auth/select-organization", { cache: "no-store" })
      .then(async (response) => {
        const result = await response.json() as { organizations?: Organization[]; error?: string };
        if (!response.ok) throw new Error(result.error || "Não foi possível carregar as empresas.");
        setOrganizations(result.organizations || []);
      })
      .catch((reason) => setError(reason instanceof Error ? reason.message : "Não foi possível carregar as empresas."))
      .finally(() => setLoading(false));
  }, []);

  async function select(organizationId: string) {
    setSaving(organizationId);
    setError("");
    const response = await fetch("/api/auth/select-organization", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ organizationId }) });
    const result = await response.json().catch(() => ({})) as { error?: string; destination?: string };
    if (!response.ok) {
      setError(result.error || "Não foi possível abrir a empresa.");
      setSaving("");
      return;
    }
    window.location.assign(result.destination || "/");
  }

  return (
    <main className="auth-page">
      <section className="panel auth-card organization-selector-card">
        <span className="eyebrow">ESCOLHA O AMBIENTE</span>
        <h1>Em qual empresa você deseja entrar?</h1>
        <p>A escolha ficará vinculada à sua sessão e será validada novamente pelo servidor em cada operação.</p>
        {loading ? <div className="auth-loading"><LoaderCircle className="spin" size={20} />Carregando empresas…</div> : (
          <div className="organization-options">
            {organizations.map((organization) => <button key={organization.id} onClick={() => void select(organization.id)} disabled={Boolean(saving)}>
              <span><Building2 size={20} /></span><div><strong>{organization.name}</strong><small>{organization.role}</small></div>{saving === organization.id && <LoaderCircle className="spin" size={18} />}
            </button>)}
          </div>
        )}
        {error && <p className="form-error" role="alert">{error}</p>}
      </section>
    </main>
  );
}
