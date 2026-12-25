import FormsList from "../../FormsList";
export const dynamic = "force-dynamic";
export default async function WorkspaceFormsPage(props: PageProps<"/admin/w/[slug]">) {
  return <FormsList slug={(await props.params).slug} />;
}
