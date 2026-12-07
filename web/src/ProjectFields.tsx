import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { IconButton } from "./ui";
import { groupProjects, updateProject, type ProjectRecord } from "./projects";
import type { Fact } from "./types";

export function ProjectFields({
  facts,
  project,
  position,
  onChange,
  onRemove,
}: {
  facts: Fact[];
  project: ProjectRecord;
  position: number;
  onChange: (facts: Fact[]) => void;
  onRemove: () => void;
}) {
  const [name, setName] = useState(project.name);
  const [details, setDetails] = useState(project.details);
  const incoming = JSON.stringify([project.name, project.details]);
  const lastEmitted = useRef(incoming);
  useEffect(() => {
    if (incoming !== lastEmitted.current) {
      setName(project.name);
      setDetails(project.details);
      lastEmitted.current = incoming;
    }
  }, [incoming]);
  const edit = (nextName: string, nextDetails: string) => {
    setName(nextName);
    setDetails(nextDetails);
    const nextFacts = updateProject(facts, project, nextName, nextDetails);
    const normalized = groupProjects(nextFacts).find(
      (record) => record.key === project.key,
    )!;
    lastEmitted.current = JSON.stringify([normalized.name, normalized.details]);
    onChange(nextFacts);
  };
  return (
    <fieldset className="project-card">
      <legend>{project.name || "Untitled project"}</legend>
      <IconButton
        className="remove-project"
        label={`Remove ${project.name || "untitled project"}`}
        onClick={onRemove}
      >
        <X size={16} />
      </IconButton>
      <div className="field">
        <label htmlFor={`project-name-${position}`}>Project name</label>
        <input
          id={`project-name-${position}`}
          maxLength={150}
          placeholder="Name of your project"
          value={name}
          onChange={(event) => edit(event.target.value, details)}
        />
      </div>
      <div className="field">
        <label htmlFor={`project-details-${position}`}>Project details</label>
        <textarea
          id={`project-details-${position}`}
          rows={Math.min(12, Math.max(4, details.split("\n").length + 1))}
          maxLength={10000}
          placeholder="Describe what you built and your contribution. Keep each point on its own line."
          value={details}
          onChange={(event) => edit(name, event.target.value)}
        />
        <span className="field-help">
          Keep all the details for this project here, including its bullet
          points.
        </span>
      </div>
    </fieldset>
  );
}
