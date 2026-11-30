import { GuardaTela } from "@/components/shell/area-protegida";

export default function Layout({ children }: LayoutProps<"/admin/paineis">) {
  return <GuardaTela tela="/admin/paineis">{children}</GuardaTela>;
}
