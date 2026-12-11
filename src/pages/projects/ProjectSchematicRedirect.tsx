import { Navigate, useParams } from "react-router-dom";

export function ProjectSchematicRedirect() {
  const { projectId } = useParams();
  return (
    <Navigate
      to={projectId ? `/projects/${projectId}/schematics` : "/library"}
      replace
    />
  );
}
