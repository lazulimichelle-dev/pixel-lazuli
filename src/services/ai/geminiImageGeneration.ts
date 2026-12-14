export type GeminiImageAspectRatio = '1:1' | '3:2' | '2:3';

export async function generateGeminiImage(
  apiKey: string,
  model: string,
  prompt: string,
  aspectRatio: GeminiImageAspectRatio = '1:1',
): Promise<{ dataUrl: string; text: string }> {
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          responseModalities: ['TEXT', 'IMAGE'],
          imageConfig: { aspectRatio },
        },
      }),
    },
  );
  const data = await response.json();
  if (!response.ok) throw new Error(data?.error?.message || `Gemini respondeu com erro ${response.status}`);
  const parts = data?.candidates?.[0]?.content?.parts || [];
  const imagePart = parts.find((part: { inlineData?: { data?: string; mimeType?: string } }) => part.inlineData?.data);
  if (!imagePart?.inlineData?.data) {
    const reason = data?.promptFeedback?.blockReason || data?.candidates?.[0]?.finishReason;
    throw new Error(reason
      ? `O Google não retornou uma imagem (motivo: ${reason}). Tente ajustar a descrição.`
      : 'O modelo não retornou uma imagem. Confira se sua chave tem acesso ao modelo de imagens.');
  }
  const mime = imagePart.inlineData.mimeType || 'image/png';
  const text = parts.filter((part: { text?: string }) => part.text)
    .map((part: { text: string }) => part.text).join('\n');
  return { dataUrl: `data:${mime};base64,${imagePart.inlineData.data}`, text };
}
