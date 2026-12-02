import { Suspense } from "react";
import { notFound } from "next/navigation";
import { exigirAdministracao } from "@/lib/dal";
import { PERMISSOES } from "@/lib/permissoes";
import { buscarCliente, listarSistemasDoCliente } from "@/lib/repo/clientes";
import { listarSistemas } from "@/lib/repo/sistemas";
import { embedsDoCliente, listarPaineis } from "@/lib/repo/paineis";
import { configSuperset } from "@/lib/superset";
import { PageHeader } from "@/components/shell/placeholder";
import { ClienteForm } from "../../cliente-form";
import { editarCliente } from "../../actions";

export default function EditarClientePage({ params }: PageProps<"/admin/clientes/[id]/editar">) {
  return (
    <div className="max-w-3xl">
      <PageHeader titulo="Editar cliente" />
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-muted" />}>
        <Formulario params={params} />
      </Suspense>
    </div>
  );
}

async function Formulario({ params }: Pick<PageProps<"/admin/clientes/[id]/editar">, "params">) {
  const [{ id }] = await Promise.all([params, exigirAdministracao(PERMISSOES.clientesCadastrar)]);
  const [cliente, atuais, ativos, paineis, embeds] = await Promise.all([
    buscarCliente(id),
    listarSistemasDoCliente(id),
    listarSistemas(),
    listarPaineis({ ativos: true }),
    embedsDoCliente(id),
  ]);
  if (!cliente) notFound();
  const jaTem = new Set(atuais.map((x) => x.sistema));
  return (
    <ClienteForm
      acao={editarCliente.bind(null, id)}
      cliente={cliente}
      sistemasAtuais={atuais}
      sistemasDisponiveis={ativos.filter((s) => !jaTem.has(s.codigo))}
      paineisSuperset={configSuperset() ? paineis.map((p) => ({ id: p.id, nome: p.nome, embedId: embeds[p.id] ?? "" })) : undefined}
    />
  );
}
