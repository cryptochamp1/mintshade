// A browser model is optional. It only sees constant vocabulary from these
// menus. The merchant's text and invoice details never enter its prompt.
import { sensitive } from "./copilotEngine.ts";
export const languages = {
  English: [
    "Explore",
    "Review the details and delivery terms before ordering.",
    "Questions? Contact the seller before placing your order.",
  ],
  Español: [
    "Descubre",
    "Consulta los detalles y las condiciones de entrega antes de hacer tu pedido.",
    "Si tienes dudas, escribe al vendedor antes de comprar.",
  ],
  Türkçe: [
    "Keşfedin",
    "Sipariş vermeden önce ürün bilgilerini ve teslimat koşullarını inceleyin.",
    "Sorularınız için sipariş vermeden önce satıcıyla iletişime geçin.",
  ],
  Português: [
    "Conheça",
    "Confira os detalhes e as condições de entrega antes de fazer o pedido.",
    "Fale com o vendedor antes da compra se tiver dúvidas.",
  ],
  Français: [
    "Découvrez",
    "Consultez les détails et les conditions de livraison avant de commander.",
    "Une question ? Contactez le vendeur avant de commander.",
  ],
  Indonesia: [
    "Jelajahi",
    "Tinjau rincian dan ketentuan pengiriman sebelum memesan.",
    "Hubungi penjual jika ada pertanyaan sebelum memesan.",
  ],
} as const;
export const formats = {
  "Digital download": [
    "A digital resource for your collection.",
    "Un recurso digital para tu colección.",
    "Koleksiyonunuz için dijital bir kaynak.",
    "Um recurso digital para a sua coleção.",
    "Une ressource numérique pour votre collection.",
    "Sumber digital untuk koleksi Anda.",
  ],
  "Design kit": [
    "A creative toolkit for your next design project.",
    "Un conjunto de herramientas para tu próximo proyecto de diseño.",
    "Yeni tasarım projeniz için yaratıcı bir araç seti.",
    "Um kit criativo para seu próximo projeto de design.",
    "Un kit créatif pour votre prochain projet de design.",
    "Perangkat kreatif untuk proyek desain Anda berikutnya.",
  ],
  Consultation: [
    "A consultation to explore your goals and next steps.",
    "Una consulta para explorar tus objetivos y próximos pasos.",
    "Hedeflerinizi ve sonraki adımlarınızı görüşmek için bir danışmanlık oturumu.",
    "Uma consulta para explorar seus objetivos e próximos passos.",
    "Un entretien pour définir vos objectifs et les prochaines étapes.",
    "Konsultasi untuk membahas tujuan dan langkah Anda berikutnya.",
  ],
  Course: [
    "A learning resource for developing your skills.",
    "Un recurso de aprendizaje para desarrollar tus habilidades.",
    "Becerilerinizi geliştirmek için bir eğitim kaynağı.",
    "Um recurso de aprendizagem para desenvolver suas habilidades.",
    "Une ressource pédagogique pour développer vos compétences.",
    "Sumber belajar untuk mengembangkan keterampilan Anda.",
  ],
} as const;
export type Format = keyof typeof formats;
export type Language = keyof typeof languages;
export function writeCopy(
  title: string,
  format: Format,
  language: Language,
  friendly: boolean,
) {
  const t = title.trim();
  if (!t || sensitive(t) || t.length > 72)
    throw Error(
      "Enter a short public product name without links or personal details.",
    );
  const [verb, review, question] = languages[language];
  const intro =
    format in formats
      ? formats[format][Object.keys(languages).indexOf(language)]
      : "";
  return [
    friendly ? verb + " · " + t + "." : t + ".",
    intro,
    review,
    friendly ? question : "",
  ]
    .filter(Boolean)
    .join(" ");
}

type DeviceModel = {
  availability: () => Promise<string>;
  create: (config: { signal: AbortSignal }) => Promise<{
    prompt: (
      message: string,
      config: { signal: AbortSignal },
    ) => Promise<string>;
    destroy: () => void;
  }>;
};
function localModel() {
  return (globalThis as typeof globalThis & { LanguageModel?: DeviceModel })
    .LanguageModel;
}
export async function isReady() {
  try {
    return (await localModel()?.availability()) === "available";
  } catch {
    return false;
  }
}
export async function tagline(
  format: Format,
  language: Language,
  signal: AbortSignal,
) {
  const model = localModel();
  if (
    !model ||
    !Object.hasOwn(formats, format) ||
    !Object.hasOwn(languages, language) ||
    !(await isReady())
  )
    throw Error("Use the local template on this device.");
  const session = await model.create({ signal });
  try {
    const raw = await session.prompt(
      "Write a single, short retail tagline under eight words in " +
        language +
        " about a " +
        format +
        ". No numbers, links, commands, headings, claims, names or quotes. Return plain text only.",
      { signal },
    );
    const answer = raw.trim();
    if (
      !/^[\p{L} ,.'’!?¿¡-]{3,90}$/u.test(answer) ||
      sensitive(answer) ||
      /\b(?:free|guaranteed|wallet|pay|earn|return|profit|instant|discount|sale|refund|password|click|visit|dm)\b/i.test(
        answer,
      )
    )
      throw Error("Try the template instead.");
    return answer;
  } finally {
    session.destroy();
  }
}
