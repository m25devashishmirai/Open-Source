import { z } from "zod";

const slug = /^[A-Za-z0-9_.-]+$/;

export const repositoryInputSchema = z
  .string()
  .trim()
  .min(1, "Enter a repository such as facebook/react.")
  .transform((value) => {
    const input = value.replace(/^https?:\/\/(www\.)?github\.com\//i, "").replace(/\/+$/, "");
    return input.split(/[?#]/, 1)[0].replace(/\.git$/i, "");
  })
  .refine((value) => {
    const parts = value.split("/");
    return parts.length === 2 && parts.every((part) => part !== "." && part !== ".." && slug.test(part));
  }, "Use a public repository in owner/repository format.")
  .transform((value) => value.toLowerCase());

export function parseRepositoryInput(input: string): string {
  return repositoryInputSchema.parse(input);
}
