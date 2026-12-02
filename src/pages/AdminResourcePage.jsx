import { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { useAsyncData } from "../hooks/useAsyncData.js";
import { getErrorMessage } from "../lib/errors.js";
import { listClients, createClient, updateClient, deleteClient, inviteClient } from "../services/clientService.js";
import { listContactRequests, updateContactRequest, deleteContactRequest } from "../services/contactRequestService.js";
import { listProjects, listProjectRequests, createProject, updateProject, deleteProject } from "../services/projectService.js";
import { listProjectUpdates, createProjectUpdate, updateProjectUpdate, deleteProjectUpdate } from "../services/projectUpdateService.js";
import { Feedback, LoadingState } from "../components/Feedback.jsx";

const resourceDefinitions = {
  requests: {
    title: "Solicitações de contato",
    resource: "requests",
    fields: [{ key: "status", label: "Status", type: "select", required: true, options: ["new", "contacted", "qualified", "closed", "spam"] }],
    columns: [["name", "Nome"], ["email", "E-mail"], ["company", "Empresa"], ["message", "Mensagem"], ["status", "Status"], ["created_at", "Recebida"]],
    canCreate: false,
  },
  clients: {
    title: "Clientes",
    resource: "clients",
    fields: [
      { key: "name", label: "Nome", required: true, maxLength: 160 },
      { key: "email", label: "E-mail", type: "email", required: true, maxLength: 254 },
      { key: "company", label: "Empresa", maxLength: 160 },
    ],
    columns: [["name", "Nome"], ["email", "E-mail"], ["company", "Empresa"], ["auth_user_id", "Conta"]],
  },
  projects: {
    title: "Projetos e portfólio",
    resource: "projects",
    fields: [
      { key: "client_id", label: "ID do cliente", required: true, pattern: "^[0-9a-fA-F-]{36}$", help: "UUID do perfil do cliente." },
      { key: "title", label: "Título", required: true, maxLength: 180 },
      { key: "description", label: "Descrição interna", type: "textarea", maxLength: 5000 },
      { key: "public_summary", label: "Resumo público", type: "textarea", maxLength: 1000, help: "Somente será publicado quando o projeto estiver concluído e marcado para o portfólio." },
      { key: "status", label: "Status", type: "select", required: true, options: ["planning", "in_progress", "review", "completed", "paused"] },
      { key: "progress", label: "Andamento (%)", type: "number", required: true, min: 0, max: 100 },
      { key: "is_portfolio", label: "Publicar no portfólio", type: "checkbox" },
    ],
    columns: [["title", "Projeto"], ["client", "Cliente / empresa"], ["description", "Descrição"], ["status", "Status"], ["progress", "Andamento"], ["is_portfolio", "Portfólio"]],
  },
  "project-requests": {
    title: "Solicitações de projetos",
    resource: "project-requests",
    fields: [
      { key: "status", label: "Status da análise", type: "select", required: true, options: ["review", "planning", "in_progress", "paused", "completed"] },
      { key: "progress", label: "Andamento (%)", type: "number", required: true, min: 0, max: 100 },
    ],
    columns: [["client", "Cliente / empresa"], ["title", "Projeto"], ["description", "Descrição"], ["status", "Status"], ["progress", "Andamento"], ["created_at", "Recebida"]],
    canCreate: false,
  },
  updates: {
    title: "Atualizações de projetos",
    resource: "updates",
    fields: [
      { key: "project_id", label: "ID do projeto", required: true, pattern: "^[0-9a-fA-F-]{36}$", help: "UUID do projeto." },
      { key: "title", label: "Título", required: true, maxLength: 180 },
      { key: "body", label: "Atualização", type: "textarea", required: true, minLength: 3, maxLength: 5000 },
      { key: "is_visible_to_client", label: "Compartilhar com o cliente", type: "checkbox" },
    ],
    columns: [["project_id", "Projeto"], ["title", "Título"], ["body", "Atualização"], ["is_visible_to_client", "Visível"]],
  },
};

const resourceServices = {
  requests: { list: listContactRequests, update: updateContactRequest, delete: deleteContactRequest },
  clients: { list: listClients, create: createClient, update: updateClient, delete: deleteClient },
  projects: { list: listProjects, create: createProject, update: updateProject, delete: deleteProject },
  "project-requests": { list: listProjectRequests, update: updateProject, delete: deleteProject },
  updates: { list: listProjectUpdates, create: createProjectUpdate, update: updateProjectUpdate, delete: deleteProjectUpdate },
};

function emptyValues(definition) {
  return Object.fromEntries(definition.fields.map((field) => [field.key, field.type === "checkbox" ? false : field.type === "number" ? "0" : ""]));
}

function formatValue(value, key) {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "Sim" : "Não";
  if (key === "created_at") return new Date(value).toLocaleString("pt-BR");
  if (key === "client" && typeof value === "object") {
    return [value.name, value.company].filter(Boolean).join(" · ") || "—";
  }
  if (key === "status" && value === "review") return "Aguardando análise";
  return String(value);
}

function formatOption(value) {
  if (value === "review") return "Aguardando análise";
  return value.replaceAll("_", " ");
}

const PAGE_SIZE = 25;

export default function AdminResourcePage() {
  const { resource: resourceKey } = useParams();
  return <AdminResourceContent key={resourceKey ?? "unknown"} resourceKey={resourceKey} />;
}

function AdminResourceContent({ resourceKey }) {
  const definition = resourceDefinitions[resourceKey];
  const service = resourceServices[resourceKey];
  const [page, setPage] = useState(0);
  const loadRecords = useCallback(
    () => service?.list({ page, pageSize: PAGE_SIZE }) ?? Promise.resolve({ records: [], count: 0 }),
    [service, page],
  );
  const { data, loading, error, reload } = useAsyncData(loadRecords);
  const [editing, setEditing] = useState(null);
  const [values, setValues] = useState(() => definition ? emptyValues(definition) : {});
  const [formError, setFormError] = useState("");
  const [operationFeedback, setOperationFeedback] = useState("");
  const [saving, setSaving] = useState(false);
  const [mutating, setMutating] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [invitingId, setInvitingId] = useState(null);
  const mutationInProgress = useRef(false);
  const records = data?.records ?? [];
  const totalCount = data?.count ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));

  useEffect(() => {
    if (!loading && data && page >= totalPages && page > 0) setPage(totalPages - 1);
  }, [data, loading, page, totalPages]);

  if (!definition) return <section><h1>Recurso não encontrado</h1><p>Selecione uma opção no menu administrativo.</p></section>;

  function startCreate() {
    setOperationFeedback("");
    setEditing("new");
    setValues(emptyValues(definition));
    setFormError("");
  }

  function startEdit(row) {
    setOperationFeedback("");
    setEditing(row.id);
    setValues(Object.fromEntries(definition.fields.map((field) => [field.key, row[field.key] ?? (field.type === "checkbox" ? false : "")])));
    setFormError("");
  }

  async function handleSave(event) {
    event.preventDefault();
    if (mutationInProgress.current) return;
    const form = event.currentTarget;
    if (!form.reportValidity()) return;
    mutationInProgress.current = true;
    setSaving(true);
    setMutating(true);
    setFormError("");
    setOperationFeedback("");
    const payload = Object.fromEntries(definition.fields.map((field) => {
      const value = values[field.key];
      if (field.type === "checkbox") return [field.key, Boolean(value)];
      if (field.type === "number") return [field.key, Number(value)];
      return [field.key, value.trim() || null];
    }));

    try {
      const creating = editing === "new";
      if (creating) {
        const record = await service.create(payload);
        if (resourceKey === "clients") {
          try {
            await inviteClient(record.id);
          } catch (inviteError) {
            setEditing(null);
            if (page === 0) await reload();
            else setPage(0);
            throw new Error(`O cliente foi cadastrado, mas o convite não foi enviado: ${getErrorMessage(inviteError)}. Use “Convidar novamente” na lista.`);
          }
        }
      } else {
        await service.update(editing, payload);
      }
      setEditing(null);
      if (creating) setPage(0);
      await reload();
      setOperationFeedback(creating && resourceKey === "clients" ? "Cliente cadastrado e convite enviado." : "Registro salvo com sucesso.");
    } catch (saveError) {
      setFormError(getErrorMessage(saveError, "Não foi possível salvar. Verifique os dados e as permissões."));
    } finally {
      mutationInProgress.current = false;
      setSaving(false);
      setMutating(false);
    }
  }

  async function handleDelete(row) {
    if (mutationInProgress.current) return;
    const label = row.title || row.name || row.email || "este registro";
    if (!window.confirm(`Excluir "${label}"? Esta ação não pode ser desfeita.`)) return;
    mutationInProgress.current = true;
    setMutating(true);
    setDeletingId(row.id);
    setOperationFeedback("");
    setFormError("");
    try {
      await service.delete(row.id);
      await reload();
      setOperationFeedback("Registro excluído com sucesso.");
    } catch (deleteError) {
      setFormError(getErrorMessage(deleteError, "Não foi possível excluir este registro."));
    } finally {
      mutationInProgress.current = false;
      setMutating(false);
      setDeletingId(null);
    }
  }

  async function handleInvite(row) {
    if (mutationInProgress.current) return;
    mutationInProgress.current = true;
    setMutating(true);
    setInvitingId(row.id);
    setOperationFeedback("");
    setFormError("");
    try {
      await inviteClient(row.id);
      await reload();
      setOperationFeedback(`Convite enviado para ${row.email}.`);
    } catch (inviteError) {
      setFormError(getErrorMessage(inviteError, "Não foi possível enviar o convite."));
    } finally {
      mutationInProgress.current = false;
      setMutating(false);
      setInvitingId(null);
    }
  }

  return (
    <section>
      <div className="admin-page-heading"><div><p className="admin-label">GERENCIAMENTO</p><h1>{definition.title}</h1><p>As alterações são salvas no banco de dados do Supabase.</p></div><div className="admin-actions"><button className="subtle-button" type="button" onClick={reload} disabled={loading || mutating}>Atualizar</button>{definition.canCreate !== false && <button className="primary-button" type="button" onClick={startCreate} disabled={mutating}>Novo registro +</button>}</div></div>
      <Feedback>{formError}</Feedback>
      <Feedback kind="success">{operationFeedback}</Feedback>
      {editing && <form className="record-form" onSubmit={handleSave}><div className="record-form-heading"><h2>{editing === "new" ? "Novo registro" : "Editar registro"}</h2><button className="subtle-button" type="button" onClick={() => setEditing(null)} disabled={saving}>Fechar</button></div><div className="record-fields">{definition.fields.map((field) => <label className={field.type === "checkbox" ? "checkbox-field" : ""} key={field.key}>{field.type === "checkbox" ? <><input type="checkbox" checked={Boolean(values[field.key])} disabled={saving} onChange={(event) => setValues({ ...values, [field.key]: event.target.checked })} />{field.label}</> : <>{field.label}{field.type === "select" ? <select required={field.required} value={values[field.key] ?? ""} disabled={saving} onChange={(event) => setValues({ ...values, [field.key]: event.target.value })}><option value="">Selecione…</option>{field.options.map((option) => <option value={option} key={option}>{formatOption(option)}</option>)}</select> : field.type === "textarea" ? <textarea value={values[field.key] ?? ""} required={field.required} minLength={field.minLength} maxLength={field.maxLength} disabled={saving} onChange={(event) => setValues({ ...values, [field.key]: event.target.value })} /> : <input type={field.type ?? "text"} value={values[field.key] ?? ""} required={field.required} min={field.min} max={field.max} maxLength={field.maxLength} pattern={field.pattern} disabled={saving} onChange={(event) => setValues({ ...values, [field.key]: event.target.value })} />}{field.help && <small>{field.help}</small>}</>}</label>)}</div><button className="primary-button" type="submit" disabled={saving}>{saving ? "Salvando…" : "Salvar"}</button></form>}
      {loading && <LoadingState />}
      {error && <Feedback>{error}</Feedback>}
      {!loading && !error && !records.length && <p className="empty-state">Nenhum registro encontrado.</p>}
      {!loading && !error && Boolean(records.length) && <><div className="data-table-wrap" role="region" aria-label={`Tabela: ${definition.title}`} tabIndex={0}><table className="data-table"><thead><tr>{definition.columns.map(([key, label]) => <th key={key}>{label}</th>)}<th>Ações</th></tr></thead><tbody>{records.map((row) => <tr key={row.id}>{definition.columns.map(([key]) => <td key={key} className={["message", "body", "description", "client"].includes(key) ? "long-cell" : ""}>{key === "auth_user_id" ? (row.auth_user_id ? "Vinculada" : "Convite pendente") : formatValue(row[key], key)}</td>)}<td><div className="table-actions">{resourceKey === "clients" && !row.auth_user_id && <button type="button" onClick={() => void handleInvite(row)} disabled={mutating}>{invitingId === row.id ? "Enviando…" : "Convidar novamente"}</button>}<button type="button" onClick={() => startEdit(row)} disabled={mutating}>Editar</button><button type="button" onClick={() => void handleDelete(row)} disabled={mutating}>{deletingId === row.id ? "Excluindo…" : "Excluir"}</button></div></td></tr>)}</tbody></table></div><div className="table-pagination"><span>Exibindo {page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, totalCount)} de {totalCount}</span><div><button className="subtle-button" type="button" onClick={() => setPage((currentPage) => currentPage - 1)} disabled={page === 0 || loading}>Anterior</button><span aria-live="polite">Página {page + 1} de {totalPages}</span><button className="subtle-button" type="button" onClick={() => setPage((currentPage) => currentPage + 1)} disabled={page + 1 >= totalPages || loading}>Próxima</button></div></div></>}
    </section>
  );
}
