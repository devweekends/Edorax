import "react";

declare module "react" {
  // WebMCP HTML attributes proposed for Chrome AI agent form/tool discovery.
  // Keep scoped to declarative form elements and expose only read-only actions
  // unless explicit user confirmation is enforced.
  interface FormHTMLAttributes<T> {
    toolname?: string;
    tooldescription?: string;
  }

  interface InputHTMLAttributes<T> {
    toolparamdescription?: string;
  }

  interface SelectHTMLAttributes<T> {
    toolparamdescription?: string;
  }

  interface TextareaHTMLAttributes<T> {
    toolparamdescription?: string;
  }
}
