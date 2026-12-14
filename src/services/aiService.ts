export interface CodeJRAIProjectContext {
  name: string;
  objective: string;
  files: {
    name: string;
    content: string;
  }[];
}

const GEMINI_API_ROOT = "https://generativelanguage.googleapis.com/v1beta";
const PRIMARY_GEMINI_MODEL = "gemini-3.5-flash-lite";
const FALLBACK_GEMINI_MODEL = "gemini-3.8-flash";

const wait = (durationMs: number) => new Promise((resolve) => window.setTimeout(resolve, durationMs));

function getGeminiErrorMessage(details: unknown): string | undefined {
  if (
    typeof details === "object" &&
    details !== null &&
    "error" in details &&
    typeof details.error === "object" &&
    details.error !== null &&
    "message" in details.error &&
    typeof details.error.message === "string"
  ) {
    return details.error.message;
  }
  return undefined;
}

async function logGeminiError(response: Response, model: string): Promise<string> {
  const rawBody = await response.text();
  let details: unknown = rawBody;
  try {
    details = JSON.parse(rawBody);
  } catch {
    // Preserve non-JSON response bodies in the diagnostic.
  }

  console.error("[CODE JR] Error de Gemini", {
    model,
    httpStatus: response.status,
    response: details
  });

  return getGeminiErrorMessage(details) ?? (rawBody || "Google no devolvió detalles adicionales.");
}

export async function callCodeJRAI(promptUser: string, projectContext: CodeJRAIProjectContext): Promise<string> {
  const apiKey = import.meta.env.VITE_GEMINI_API_KEY;

  if (!apiKey?.trim()) {
    throw new Error("Falta configurar la API Key de Gemini en el archivo .env");
  }

  const systemPrompt = `
Eres CODE JR, un asistente de Inteligencia Artificial especializado en enseñar y asistir a desarrolladores web junior y estudiantes.
El usuario está trabajando en el proyecto "${projectContext.name}".
Su objetivo principal es: "${projectContext.objective}".

Estado actual de los archivos del proyecto:
${projectContext.files.map((file) => `--- ${file.name} ---\n${file.content}`).join('\n\n')}

Responde de manera didáctica y clara. Para solicitudes que requieran código, explica la solución para una persona junior y entrega código listo para integrar.
`;

  const requestBody = JSON.stringify({
    systemInstruction: {
      parts: [{ text: systemPrompt }]
    },
    contents: [
      { role: "user", parts: [{ text: promptUser }] }
    ],
    generationConfig: {
      temperature: 0.3,
      responseMimeType: "application/json"
    }
  });
  const sendRequest = (model: string) => {
    const modelId = model.replace(/^models\//, "");
    const url = GEMINI_API_ROOT + "/models/" + modelId + ":generateContent?key=" + encodeURIComponent(apiKey);
    return fetch(
      url,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: requestBody
    }
    );
  };

  const retryDelays = [600, 1200];
  const sendWithRetries = async (model: string): Promise<{
    response?: Response;
    status?: number;
    providerMessage?: string;
    networkError?: string;
  }> => {
    for (let attempt = 0; attempt <= retryDelays.length; attempt += 1) {
      let response: Response;
      try {
        response = await sendRequest(model);
      } catch (error) {
        const networkError = error instanceof Error ? error.message : "Error de red al conectar con Gemini.";
        console.error("[CODE JR] Error de red al conectar con Gemini", { model, attempt: attempt + 1, error });
        if (attempt < retryDelays.length) {
          await wait(retryDelays[attempt]);
          continue;
        }
        return { networkError };
      }

      if (response.ok) return { response };

      const providerMessage = await logGeminiError(response, model);
      const isTransient = response.status === 503 || response.status === 429;
      if (isTransient && attempt < retryDelays.length) {
        await wait(retryDelays[attempt]);
        continue;
      }
      return { status: response.status, providerMessage };
    }

    return { networkError: "No se pudo conectar con Gemini." };
  };

  let result = await sendWithRetries(PRIMARY_GEMINI_MODEL);
  let activeModel = PRIMARY_GEMINI_MODEL;
  let usedFallback = false;
  if (!result.response && (result.status === 503 || result.status === 429 || result.status === 404)) {
    usedFallback = true;
    activeModel = FALLBACK_GEMINI_MODEL;
    result = await sendWithRetries(FALLBACK_GEMINI_MODEL);
  }

  if (!result.response) {
    if (result.networkError) {
      throw new Error("No se pudo conectar con el servicio de IA: " + result.networkError);
    }
    const fallbackMessage = usedFallback ? " con el modelo de respaldo " + FALLBACK_GEMINI_MODEL : "";
    throw new Error("Gemini respondió con el estado " + result.status + fallbackMessage + ": " + (result.providerMessage ?? "Google no devolvió detalles adicionales."));
  }

  const data = await result.response.json();
  const content: unknown = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (typeof content !== "string" || !content.trim()) {
    throw new Error("CODE JR no recibió una respuesta válida. Inténtalo de nuevo.");
  }

  return content;
}
