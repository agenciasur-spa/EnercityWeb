/**
 * Content fetcher functions with hardcoded fallbacks.
 * Each function queries Supabase, caches via content-cache,
 * and returns current hardcoded values if Supabase fails.
 */

import { supabase } from './supabase';
import { getCached } from './content-cache';
import type {
  StatItem,
  Project,
  Solution,
  NavLink,
  HeroContent,
  GuaranteeContent,
  ContactCtaContent,
  FooterContent,
  SectionHeader,
  ProjectsSectionContent,
  Testimonial,
  EmpresasHeroContent,
  EmpresasCostProblemContent,
  EmpresasValuePropositionContent,
  EmpresasBenefitCardsContent,
  EmpresasProcessContent,
  EmpresasChecklistContent,
  EmpresasContactContent,
} from '../types/content';
import type { BlogCategory, BlogPostWithCategory, PaginatedPosts } from '../types/blog';

// ────────────────────────────────────────────────
// NORMALIZATION HELPERS
// ────────────────────────────────────────────────

/**
 * Normalize a JSONB value that should be an array.
 *
 * When the admin editor saves array fields (cardStats, cards, benefits, socials),
 * it may have stored them as JSON strings instead of JSONB arrays:
 *   DB has: { "cardStats": "[{\"value\":...}]" }  ← string
 *   DB should have: { "cardStats": [{"value":...}] }  ← array
 *
 * This helper handles both cases: if the value is already an array, return it;
 * if it's a string, parse it; otherwise return an empty array.
 */
function normalizeArray<T>(value: unknown): T[] {
  if (Array.isArray(value)) return value as T[];
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

/**
 * Detect if an object is an "indexed string" — a string that got
 * expanded into {"0":"I","1":"n","2":"g",...} by a serialization bug.
 * Handles both pure indexed objects and those with extra keys like "text".
 */
function isIndexedString(obj: Record<string, unknown>): boolean {
  const keys = Object.keys(obj);
  if (keys.length === 0) return false;
  // Check if numeric keys form a sequential sequence starting at "0"
  const numericKeys = keys.filter((k) => /^\d+$/.test(k)).sort((a, b) => Number(a) - Number(b));
  if (numericKeys.length === 0) return false;
  for (let i = 0; i < numericKeys.length; i++) {
    if (numericKeys[i] !== String(i)) return false;
  }
  return true;
}

/**
 * Reconstruct a string from an indexed object like {"0":"I","1":"n",...}.
 */
function unindexString(obj: Record<string, unknown>): string {
  const keys = Object.keys(obj).sort((a, b) => Number(a) - Number(b));
  return keys.map((k) => obj[k]).join('');
}

/**
 * Normalize an array that should contain plain strings.
 *
 * Handles three known formats:
 * 1. Plain strings: ["foo", "bar"] ← ideal
 * 2. Admin format objects: [{text: "foo"}, {text: "bar"}] ← extract .text
 * 3. Corrupted indexed objects: [{"0":"f","1":"o","2":"o"}] ← reconstruct string
 */
function normalizeStringArray(value: unknown): string[] {
  const raw = normalizeArray<unknown>(value);
  return raw.map((item) => {
    if (typeof item === 'string') return item;
    if (typeof item === 'object' && item !== null) {
      const obj = item as Record<string, unknown>;
      // Corrupted indexed string: {"0":"I","1":"n",...} — check FIRST
      // because corruption can also have a "text" key (empty string)
      if (isIndexedString(obj)) return unindexString(obj);
      // Admin saves {text: "..."} objects — extract the text
      if ('text' in obj && typeof obj.text === 'string') return obj.text;
    }
    return String(item ?? '');
  });
}

/**
 * Validate that all string fields in CMS data are actually strings.
 * Logs detailed error if any field is an object/array/buffer.
 */
function validateStringFields(obj: Record<string, unknown>, context: string): void {
  for (const [key, value] of Object.entries(obj)) {
    if (value === null || value === undefined) continue;
    if (typeof value === 'string') continue;
    if (Array.isArray(value)) {
      // Arrays are OK if they contain objects
      continue;
    }
    if (typeof value === 'object') {
      console.error(`[CMS VALIDATION ERROR] ${context}.${key} is not a string! Type: ${typeof value}, Value:`, JSON.stringify(value).substring(0, 200));
    }
  }
}

// ────────────────────────────────────────────────
// HARDCODED FALLBACKS (current production values)
// ────────────────────────────────────────────────

const FALLBACK_HERO: HeroContent = {
  badge: '8 años de ingeniería fotovoltaica',
  headline: 'Tu inversión solar',
  headlineAccent: 'garantizada.',
  subheadline:
    'Expertos en energía fotovoltaica. Diseñamos soluciones que generan ahorro real hasta que tu proyecto se pague solo.',
  ctaPrimary: 'Simular mi ahorro ahora',
  ctaSecondary: 'Ver proyectos industriales',
  cardTitle: 'Doble',
  cardSubtitle: 'Garantía Real',
  cardStats: [
    { value: '120', label: 'Meses ROI Estimado' },
    { value: '10 Años', label: 'Soporte Técnico Especializado' },
  ],
  backgroundImage: 'https://images.unsplash.com/photo-1508514177221-188b1cf16e9d?auto=format&fit=crop&q=80',
  backgroundVideo: undefined,
};

const FALLBACK_STATS: StatItem[] = [
  {
    id: '1',
    value: '500+',
    label: 'Proyectos Instalados',
    description: 'Hogares y empresas',
    icon: 'Users',
    sort_order: 1,
    active: true,
  },
  {
    id: '2',
    value: '15MW',
    label: 'Capacidad Generada',
    description: 'Energía limpia total',
    icon: 'Zap',
    sort_order: 2,
    active: true,
  },
  {
    id: '3',
    value: '8+',
    label: 'Años Experiencia',
    description: 'Ingeniería experta',
    icon: 'Award',
    sort_order: 3,
    active: true,
  },
  {
    id: '4',
    value: '98%',
    label: 'Clientes Satisfechos',
    description: 'Post-venta garantizada',
    icon: 'CheckCircle',
    sort_order: 4,
    active: true,
  },
];

const FALLBACK_PROJECTS: Project[] = [
  {
    id: '1',
    name: 'Planta Industrial Maipú',
    type: 'Logística',
    image_url: 'https://images.unsplash.com/photo-1509391366360-2e959784a276?auto=format&fit=crop&w=600&q=80',
    saving: '45%',
    saving_label: 'Ahorro Mensual',
    alt_text: 'Instalación solar en galpón industrial Enercity Maipú',
    sort_order: 1,
    active: true,
  },
  {
    id: '2',
    name: 'Viña del Maipo',
    type: 'Agricultura',
    image_url: 'https://images.unsplash.com/photo-1508514177221-188b1cf16e9d?auto=format&fit=crop&w=600&q=80',
    saving: '$12M',
    saving_label: 'Ahorro Anual',
    alt_text: 'Paneles solares Enercity en viñedo chileno',
    sort_order: 2,
    active: true,
  },
  {
    id: '3',
    name: 'Clínica San Borja',
    type: 'Salud',
    image_url: 'https://images.unsplash.com/photo-1613665813446-82a78c468a1d?auto=format&fit=crop&w=600&q=80',
    saving: '220kWp',
    saving_label: 'Potencia Instalada',
    alt_text: 'Sistema solar Enercity en techo de edificio comercial Santiago',
    sort_order: 3,
    active: true,
  },
];

const FALLBACK_SOLUTIONS: Solution[] = [
  {
    id: 'on-grid',
    slug: 'on-grid',
    title: 'Sistemas On-Grid',
    badge: 'Más popular',
    description:
      'Energía inteligente para ciudades. Genera, consume y vende tus excedentes legalmente con Net Billing.',
    features: [
      'Conexión a red pública',
      'Inyección de excedentes',
      'Sin baterías requeridas',
      'Máxima rentabilidad',
    ],
    tooltip:
      'Sistema conectado a la red pública. Genera energía del sol durante el día, consume de la red por la noche, e inyecta excedentes con Net Billing.',
    icon: 'Sun',
    color: 'rgb(240, 126, 4)',
    colorbg: 'rgba(240, 126, 4, 0.08)',
    sort_order: 1,
    active: true,
  },
  {
    id: 'off-grid',
    slug: 'off-grid',
    title: 'Sistemas Off-Grid',
    badge: 'Independencia total',
    description:
      'La solución definitiva para parcelas o zonas sin acceso a la red eléctrica tradicional.',
    features: [
      'Autonomía energética',
      'Baterías de alta densidad',
      'Ideal para zonas rurales',
      'Cero facturas eléctricas',
    ],
    tooltip:
      'Sistema autónomo con baterías. Ideal para zonas rurales sin acceso a red eléctrica. Almacena energía para usar 24/7.',
    icon: 'Battery',
    color: 'rgb(74, 175, 77)',
    colorbg: 'rgba(74, 175, 77, 0.08)',
    sort_order: 2,
    active: true,
  },
  {
    id: 'hybrid',
    slug: 'hybrid',
    title: 'Sistemas Híbridos',
    badge: 'Lo mejor de dos mundos',
    description:
      'Mantén la conexión a la red pero con respaldo de baterías para cortes de luz.',
    features: [
      'Respaldo ante apagones',
      'Optimización de consumo',
      'Gestión inteligente',
      'Continuidad operativa',
    ],
    tooltip:
      'Combina paneles, baterías y conexión a red. Inyecta excedentes y tiene respaldo automático ante cortes de suministro.',
    icon: 'Zap',
    color: 'rgb(240, 126, 4)',
    colorbg: 'rgba(240, 126, 4, 0.08)',
    sort_order: 3,
    active: true,
  },
  {
    id: 'maintenance',
    slug: 'maintenance',
    title: 'Mantención',
    badge: 'Protege tu inversión',
    description:
      'Limpieza técnica y revisión de sistemas para asegurar el 100% de rendimiento.',
    features: [
      'Limpieza técnica',
      'Termografía de paneles',
      'Informe de rendimiento',
      'Extensión de vida útil',
    ],
    tooltip:
      'Servicio de limpieza y revisión técnica profesional para mantener tus paneles al 100% de rendimiento todo el año.',
    icon: 'Wrench',
    color: 'rgb(21, 70, 96)',
    colorbg: 'rgba(21, 70, 96, 0.08)',
    sort_order: 4,
    active: true,
  },
];

const FALLBACK_NAVBAR_LINKS: NavLink[] = [
  { id: '1', location: 'navbar', label: 'Inicio', href: '#inicio', sort_order: 1, active: true },
  { id: '2', location: 'navbar', label: 'Nosotros', href: '#nosotros', sort_order: 2, active: true },
  { id: '3', location: 'navbar', label: 'Soluciones', href: '#soluciones', sort_order: 3, active: true },
  { id: '4', location: 'navbar', label: 'Simulador', href: '#simulador-section', sort_order: 4, active: true },
  { id: '5', location: 'navbar', label: 'Empresas', href: '/empresas', sort_order: 5, active: true },
  { id: '6', location: 'navbar', label: 'Noticias', href: '/blog', sort_order: 60, active: true },
];

const FALLBACK_FOOTER_LINKS: NavLink[] = [
  { id: '7', location: 'footer', label: 'Inicio', href: '/#inicio', sort_order: 1, active: true },
  { id: '8', location: 'footer', label: 'Soluciones', href: '/#soluciones', sort_order: 2, active: true },
  { id: '9', location: 'footer', label: 'Simulador', href: '/#simulador-section', sort_order: 3, active: true },
  { id: '10', location: 'footer', label: 'Noticias', href: '/blog', sort_order: 60, active: true },
];

const FALLBACK_GUARANTEES: GuaranteeContent = {
  headerTag: 'Nuestro Diferenciador',
  headerTitle: 'La Doble Garantía',
  headerTitleAccent: 'Enercity',
  headerDescription:
    'Nos involucramos de principio a fin. Si nosotros no confiamos en la instalación, no te la vendemos.',
  cards: [
    {
      title: 'Inversión Protegida',
      subtitle: 'Hasta 120 meses',
      description:
        'Cubrimos la instalación y los equipos hasta la recuperación total de tu inversión (ROI), con un máximo de 10 años.',
      tag: 'Garantía de ROI',
      icon: 'ShieldCheck',
      color: '#F07E04',
    },
    {
      title: 'Extensión Técnica',
      subtitle: 'Hasta 10 años',
      description:
        'Si recuperas tu inversión antes de los 10 años (lo habitual), extendemos la garantía de tus equipos sin costo extra.',
      tag: 'Sin costo adicional',
      icon: 'Zap',
      color: '#4AAF4D',
    },
  ],
};

const FALLBACK_CONTACT_CTA: ContactCtaContent = {
  tagline: '¿Hablamos?',
  headline: '¿Listo para transformar',
  headlineAccent: 'tu consumo energético?',
  benefits: [
    { icon: 'Globe', text: 'Consultoría técnica personalizada sin costo' },
    { icon: 'BarChart3', text: 'Análisis de rentabilidad y ROI en 48h' },
    { icon: 'Zap', text: 'Presupuesto detallado llave en mano' },
  ],
};

const FALLBACK_SOLUTIONS_HEADER: SectionHeader = {
  tag: 'Nuestras Soluciones',
  title: 'Cuatro soluciones, un solo objetivo:',
  titleAccent: 'tu independencia energética.',
};

const FALLBACK_PROJECTS_HEADER: ProjectsSectionContent = {
  tag: 'Confianza de Escala Industrial',
  title: 'Si lo hacemos para plantas,',
  titleAccent: 'imagina lo que hacemos por ti.',
  description:
    'Desde pastelerías industriales hasta clínicas, viñas y centros logísticos en todo Chile. Cada proyecto residencial que ejecutamos lleva el mismo rigor de ingeniería certificada, monitoreo proactivo y post-venta garantizada que aplicamos en soluciones B2B de gran escala.',
  features: [
    'Ingeniería de precisión para hogares e industrias',
    'Instalaciones certificadas bajo estricta normativa SEC',
    'ROI documentado y monitoreo de ahorro en tiempo real',
  ],
  ctaText: 'Ver Catálogo de Proyectos',
};

const FALLBACK_FOOTER: FooterContent = {
  description:
    'Expertos en soluciones fotovoltaicas innovadoras y respetuosas con el medio ambiente en todo Chile.',
  address: 'Av. Providencia 1208, Of. 404, Santiago, Chile',
  phone: '+56 9 1234 5678',
  email: 'contacto@enercity.cl',
  socials: [
    { icon: 'Facebook', href: '#', label: 'Facebook (próximamente)' },
    { icon: 'Linkedin', href: '#', label: 'LinkedIn (próximamente)' },
    { icon: 'Instagram', href: '#', label: 'Instagram (próximamente)' },
  ],
};

// ──────────────────────────────────────
// FETCHER FUNCTIONS
// ──────────────────────────────────────

export async function getHeroContent(): Promise<HeroContent> {
  return getCached<HeroContent>(
    'site_content:hero',
    async () => {
      const { data, error } = await supabase
        .from('site_content')
        .select('data')
        .eq('section', 'hero')
        .single();

      if (error || !data?.data) throw error || new Error('No hero data');
      const raw = data.data as Record<string, unknown>;
      validateStringFields(raw, 'hero');
      return {
        ...raw,
        cardStats: normalizeArray<{ value: string; label: string }>(raw.cardStats),
      } as HeroContent;
    },
    FALLBACK_HERO
  );
}

export async function getStats(): Promise<StatItem[]> {
  return getCached<StatItem[]>(
    'stats',
    async () => {
      const { data, error } = await supabase
        .from('stats')
        .select('*')
        .eq('active', true)
        .order('sort_order', { ascending: true });

      if (error || !data) throw error || new Error('No stats data');
      return data as StatItem[];
    },
    FALLBACK_STATS
  );
}

export async function getProjects(): Promise<Project[]> {
  return getCached<Project[]>(
    'projects',
    async () => {
      const { data, error } = await supabase
        .from('projects')
        .select('*')
        .eq('active', true)
        .order('sort_order', { ascending: true });

      if (error || !data) throw error || new Error('No projects data');
      return data as Project[];
    },
    FALLBACK_PROJECTS
  );
}

export async function getSolutions(): Promise<Solution[]> {
  return getCached<Solution[]>(
    'solutions',
    async () => {
      const { data, error } = await supabase
        .from('solutions')
        .select('*')
        .eq('active', true)
        .order('sort_order', { ascending: true });

      if (error || !data) throw error || new Error('No solutions data');
      return data as Solution[];
    },
    FALLBACK_SOLUTIONS
  );
}

export async function getGuaranteesContent(): Promise<GuaranteeContent> {
  return getCached<GuaranteeContent>(
    'site_content:guarantees',
    async () => {
      const { data, error } = await supabase
        .from('site_content')
        .select('data')
        .eq('section', 'guarantees')
        .single();

      if (error || !data?.data) throw error || new Error('No guarantees data');
      const raw = data.data as Record<string, unknown>;
      validateStringFields(raw, 'guarantees');
      return {
        ...raw,
        cards: normalizeArray<GuaranteeContent['cards'][number]>(raw.cards),
      } as GuaranteeContent;
    },
    FALLBACK_GUARANTEES
  );
}

export async function getContactCtaContent(): Promise<ContactCtaContent> {
  return getCached<ContactCtaContent>(
    'site_content:contact_cta',
    async () => {
      const { data, error } = await supabase
        .from('site_content')
        .select('data')
        .eq('section', 'contact_cta')
        .single();

      if (error || !data?.data) throw error || new Error('No contact_cta data');
      const raw = data.data as Record<string, unknown>;
      return {
        ...raw,
        benefits: normalizeArray<ContactCtaContent['benefits'][number]>(raw.benefits),
      } as ContactCtaContent;
    },
    FALLBACK_CONTACT_CTA
  );
}

export async function getNavLinks(location: 'navbar' | 'footer'): Promise<NavLink[]> {
  return getCached<NavLink[]>(
    `nav_links:${location}`,
    async () => {
      const { data, error } = await supabase
        .from('nav_links')
        .select('*')
        .eq('location', location)
        .eq('active', true)
        .order('sort_order', { ascending: true });

      if (error || !data) throw error || new Error('No nav_links data');
      return data as NavLink[];
    },
    location === 'navbar' ? FALLBACK_NAVBAR_LINKS : FALLBACK_FOOTER_LINKS
  );
}

export async function getFooterContent(): Promise<FooterContent> {
  return getCached<FooterContent>(
    'site_content:footer',
    async () => {
      const { data, error } = await supabase
        .from('site_content')
        .select('data')
        .eq('section', 'footer')
        .single();

      if (error || !data?.data) throw error || new Error('No footer data');
      const raw = data.data as Record<string, unknown>;
      return {
        ...raw,
        socials: normalizeArray<FooterContent['socials'][number]>(raw.socials),
      } as FooterContent;
    },
    FALLBACK_FOOTER
  );
}

export async function getSolutionsSectionHeader(): Promise<SectionHeader> {
  return getCached<SectionHeader>(
    'site_content:solutions_section',
    async () => {
      const { data, error } = await supabase
        .from('site_content')
        .select('data')
        .eq('section', 'solutions_section')
        .single();

      if (error || !data?.data) throw error || new Error('No solutions_section data');
      return data.data as SectionHeader;
    },
    FALLBACK_SOLUTIONS_HEADER
  );
}

export async function getProjectsSectionHeader(): Promise<ProjectsSectionContent> {
  return getCached<ProjectsSectionContent>(
    'site_content:projects_section',
    async () => {
      const { data, error } = await supabase
        .from('site_content')
        .select('data')
        .eq('section', 'projects_section')
        .single();

      if (error || !data?.data) throw error || new Error('No projects_section data');
      const raw = data.data as Record<string, unknown>;
      return {
        ...raw,
        features: normalizeStringArray(raw.features),
      } as ProjectsSectionContent;
    },
    FALLBACK_PROJECTS_HEADER
  );
}

// ────────────────────────────────────────────────
// NEW SEO DATA
// ────────────────────────────────────────────────

export async function getFAQ(): Promise<{ pregunta: string; respuesta: string }[]> {
  return getCached<{ pregunta: string; respuesta: string }[]>(
    'site_content:faq',
    async () => {
      const { data, error } = await supabase
        .from('site_content')
        .select('data')
        .eq('section', 'faq')
        .single();

      if (error || !data?.data) throw error || new Error('No FAQ data');
      return data.data as { pregunta: string; respuesta: string }[];
    },
    []
  );
}

export async function getBusinessInfo(): Promise<{
  razonSocial: string;
  nombreLegal: string;
  direccion: string;
  cobertura: string;
  telefono: string;
  email: string;
  horario: string;
  rut: string;
  horarioZona: string;
  servicios: string[];
  marcasPaneles: string[];
  inversores: string[];
  rangoProyectos: string;
  anosExperiencia: string;
  cantidadInstalaciones: string;
  diferenciadores: string;
  certificaciones: string;
  garantias: string[];
  casosExito: string[];
}> {
  return getCached<{
    razonSocial: string;
    nombreLegal: string;
    direccion: string;
    cobertura: string;
    telefono: string;
    email: string;
    horario: string;
    rut: string;
    horarioZona: string;
    servicios: string[];
    marcasPaneles: string[];
    inversores: string[];
    rangoProyectos: string;
    anosExperiencia: string;
    cantidadInstalaciones: string;
    diferenciadores: string;
    certificaciones: string;
    garantias: string[];
    casosExito: string[];
  }>(
    'site_content:business_info',
    async () => {
      const { data, error } = await supabase
        .from('site_content')
        .select('data')
        .eq('section', 'business_info')
        .single();

      if (error || !data?.data) throw error || new Error('No business_info data');
      return data.data as {
        razonSocial: string;
        nombreLegal: string;
        direccion: string;
        cobertura: string;
        telefono: string;
        email: string;
        horario: string;
        rut: string;
        horarioZona: string;
        servicios: string[];
        marcasPaneles: string[];
        inversores: string[];
        rangoProyectos: string;
        anosExperiencia: string;
        cantidadInstalaciones: string;
        diferenciadores: string;
        certificaciones: string;
        garantias: string[];
        casosExito: string[];
      };
    },
    {
      razonSocial: 'Enercity SpA',
      nombreLegal: 'Enercity SpA',
      direccion: 'Av. Pedro de Valdivia 273, oficina 1611, Providencia, Chile',
      cobertura: 'Región Metropolitana (residencial), todo Chile (industrial)',
      telefono: '+56 9 2902 8578',
      email: 'contacto@enercity.cl',
      horario: '08:30 a 18:30 horas',
      rut: '76.933.266-9',
      horarioZona: 'America/Santiago',
      servicios: ['Diseño e instalación de sistemas fotovoltaicos', 'Mantención y optimización de plantas solares'],
      marcasPaneles: ['Trina Solar', 'JA Solar', 'Seraphim', 'Canadian Solar'],
      inversores: ['Huawei', 'GoodWe'],
      rangoProyectos: 'desde soluciones de menor escala hasta desarrollos de gran capacidad',
      anosExperiencia: '8',
      cantidadInstalaciones: '~150',
      diferenciadores: 'Desarrollo integral del proyecto: gestionamos cada etapa con equipo propio desde diseño hasta instalación y certificación. Instalaciones certificadas por SEC. Garantías sólidas (hasta ROI de inversión, garantía de equipos 12-25 años). Trayectoria de más de 150 instalaciones.',
      certificaciones: 'Certificaciones SEC, certificación SEC de los equipos, normas eléctricas chilenas',
      garantias: [
        'Garantía de instalación hasta recuperación de inversión (4-6 años residencial, 3-6 años industrial)',
        'Garantía de productos: inversores 10 años, paneles 12 años de fábrica y 25 años de eficiencia'
      ],
      casosExito: [
        'Residencial: Casa Pilar Bienzobas, Casa Katiuska, Casa José Miguel, Casa Eva Salgado, Casa Soraya, Casa Eduardo Piraino, Casa Roberto Stelker, Casa Luciano',
        'Industrial: Dulcería Norma, Limatco, APV S.A., TNB Alimento, Agrícola Mallarauco, Carnicería Soto, Botillería Juan Yevenes, Codam, Blue Light, Agrícola La Hornilla, Ferretería Lirquén, SOF South Organics Fruits, Flexi Chile, Thingstek'
      ]
    }
  );
}

// ────────────────────────────────────────────────
// TESTIMONIALS
// ────────────────────────────────────────────────

export async function getTestimonials(): Promise<Testimonial[]> {
  return getCached<Testimonial[]>(
    'testimonials',
    async () => {
      const { data, error } = await supabase
        .from('testimonials')
        .select('*')
        .eq('active', true)
        .order('sort_order', { ascending: true });

      if (error || !data) throw error || new Error('No testimonials data');
      return data as Testimonial[];
    },
    [] // No fallback — empty array if no testimonials yet
  );
}

// ────────────────────────────────────────────────
// EMPRESAS LANDING PAGE
// ────────────────────────────────────────────────

const FALLBACK_EMPRESAS_HERO: EmpresasHeroContent = {
  badge: 'Energía Solar Empresarial',
  headline: 'Reduce tus costos',
  headlineAccent: 'eléctricos',
  subheadline:
    'Instalamos, operamos y monitoreamos tu sistema fotovoltaico con garantía de instalación y soporte técnico especializado.',
  ctaPrimary: 'Evalúa tu proyecto',
  ctaSecondary: 'Energía para tu hogar',
};

const FALLBACK_EMPRESAS_COST_PROBLEM: EmpresasCostProblemContent = {
  tagline: 'Costos Eléctricos',
  headline: 'Los costos eléctricos están',
  headlineAccent: 'golpeando tus márgenes',
  bulletPoints: [
    'Tarifas eléctricas en alza que suben de forma sostenida.',
    'Costos por kWh que disminuyen utilidades, especialmente en industrias, bodegas y PYMEs.',
    'Alta dependencia de distribuidoras y exposición a volatilidad tarifaria.',
    'Presión por cumplir estándares ESG y reducir huella de carbono en cadenas de suministro.',
  ],
};

const FALLBACK_EMPRESAS_VALUE_PROP: EmpresasValuePropositionContent = {
  tagline: 'Enercity',
  headline: 'Enercity para',
  headlineAccent: 'empresas y pymes',
  description:
    'Soluciones fotovoltaicas industriales con ingeniería de alto estándar. Somos especialistas en proyectos industriales y comerciales. Con más de 8 años en el rubro, diseñamos e instalamos sistemas fotovoltaicos llave en mano.',
  points: [
    { icon: 'Briefcase', text: 'Ingeniería y diseño técnico para tu negocio.' },
    { icon: 'ShieldCheck', text: 'Instalación certificada y gestión completa SEC.' },
    { icon: 'Zap', text: 'Equipos Huawei con garantía hasta 10 años y paneles 25.' },
    { icon: 'Clock', text: 'Monitoreo 24/7 y servicio postventa real.' },
    { icon: 'TrendingDown', text: 'Diferentes opciones de financiamiento / crédito verde.' },
  ],
  ctaText: 'Evaluar mi proyecto',
  ctaHref: '#contacto',
};

const FALLBACK_EMPRESAS_BENEFIT_CARDS: EmpresasBenefitCardsContent = {
  tagline: 'Beneficios',
  headline: '¿Qué logras con una planta',
  headlineAccent: 'solar industrial?',
  cards: [
    {
      id: '1',
      title: 'Reducción inmediata de costos',
      summary: 'Impacto directo en OPEX desde el inicio.',
      detail:
        'Disminuye tu boleta eléctrica desde el primer mes con energía generada por tu propia planta.',
      icon: 'TrendingDown',
      color: '#F07E04',
    },
    {
      id: '2',
      title: 'Estabilidad ante alzas tarifarias',
      summary: 'Menos volatilidad, más control financiero.',
      detail:
        'Fijas parte de tu costo eléctrico por más de 25 años, reduciendo exposición a volatilidad.',
      icon: 'BarChart3',
      color: '#154660',
    },
    {
      id: '3',
      title: 'Cumplimiento ESG',
      summary: 'Mejor percepción y acceso a oportunidades.',
      detail:
        'Mejora tu imagen corporativa, cumple normativas y reduce la huella de carbono.',
      icon: 'Leaf',
      color: '#4AAF4D',
    },
    {
      id: '4',
      title: 'Operación continua y segura',
      summary: 'Monitoreo y soporte para continuidad operacional.',
      detail:
        'Monitoreo en tiempo real, mantenimiento programado y soporte técnico especializado.',
      icon: 'ShieldCheck',
      color: '#F07E04',
    },
  ],
};

const FALLBACK_EMPRESAS_PROCESS: EmpresasProcessContent = {
  tagline: 'Proceso',
  headline: 'Un proceso claro, rápido y',
  headlineAccent: 'diseñado para empresas',
  steps: [
    {
      step: 1,
      title: 'Reunión técnica y diagnóstico energético',
      description:
        'Revisamos tu consumo, boletas eléctricas, superficie disponible y factibilidad.',
      icon: 'ClipboardList',
    },
    {
      step: 2,
      title: 'Diseño, instalación y certificación',
      description:
        'Diseñamos e instalamos tu planta con equipos certificados, en paralelo con la tramitaciones SEC.',
      icon: 'Wrench',
    },
    {
      step: 3,
      title: 'Generación diaria y monitoreo 24/7',
      description:
        'Acceso a plataforma de monitoreo, reportes y soporte permanente.',
      icon: 'Activity',
    },
  ],
};

const FALLBACK_EMPRESAS_WHATS_INCLUDED: EmpresasChecklistContent = {
  tagline: 'Incluido',
  headline: '¿Qué incluye tu proyecto',
  headlineAccent: 'fotovoltaico?',
  items: [
    { title: 'Paneles solares industriales', description: 'Tier-1, garantía 25 años', icon: 'Sun' },
    { title: 'Inversor Huawei', description: 'Con monitoreo integrado', icon: 'Cpu' },
    { title: 'Cableado y protecciones industriales', description: 'Materiales certificados', icon: 'Cable' },
    { title: 'Conexión y tramitación con distribuidora', description: 'Gestión completa', icon: 'Plug' },
    { title: 'Certificación SEC', description: 'Cumplimiento normativo', icon: 'FileCheck' },
    { title: 'Monitoreo 24/7 desde app y plataforma web', description: 'Control total', icon: 'MonitorSmartphone' },
  ],
};

const FALLBACK_EMPRESAS_FAQ: { pregunta: string; respuesta: string }[] = [
  {
    pregunta: '¿Instalan sistemas On Grid u Off Grid?',
    respuesta:
      'Trabajamos principalmente con sistemas On Grid industriales, que permiten inyectar excedentes a la red. Para zonas sin conexión o con cortes frecuentes, evaluamos sistemas híbridos con respaldo de baterías.',
  },
  {
    pregunta: '¿Cuánto dura la garantía?',
    respuesta:
      'Paneles solares hasta 25 años, inversores hasta 10 años según el fabricante. Adicionalmente entregamos garantía de instalación y soporte técnico postventa.',
  },
  {
    pregunta: '¿Qué marca de inversores utilizan?',
    respuesta:
      'Huawei, Fronius, Sungrow, y otras marcas líderes del mercado con soporte técnico local y repuestos disponibles en Chile.',
  },
  {
    pregunta: '¿Qué pasa si se corta la luz?',
    respuesta:
      'La planta se apaga por seguridad. En sistemas On Grid no hay generación sin red. Si necesitas respaldo ante cortes, evaluamos un sistema híbrido con baterías.',
  },
  {
    pregunta: '¿Qué incluye la cotización?',
    respuesta:
      'Estudio de consumo, diseño preliminar, simulación de ahorro, propuesta técnica y económica detallada sin costo.',
  },
  {
    pregunta: '¿Puedo mantener mi medidor actual?',
    respuesta:
      'Sólo si ya posees medidor inteligente. De lo contrario, gestionamos el cambio de medidor ante tu distribuidora como parte del proyecto.',
  },
];

const FALLBACK_EMPRESAS_CONTACT: EmpresasContactContent = {
  tagline: 'Contacto',
  headline: 'Reduce tus costos eléctricos y',
  headlineAccent: 'asegura tu operación',
  description:
    'Con energía solar tu empresa produce su propia electricidad, baja costos y gana independencia.',
};

// ────────────────────────────────────────────────
// EMPRESAS FETCHER FUNCTIONS
// ────────────────────────────────────────────────

export async function getEmpresasHeroContent(): Promise<EmpresasHeroContent> {
  return getCached<EmpresasHeroContent>(
    'site_content:empresas_hero',
    async () => {
      const { data, error } = await supabase
        .from('site_content')
        .select('data')
        .eq('section', 'empresas_hero')
        .single();

      if (error || !data?.data) throw error || new Error('No empresas_hero data');
      validateStringFields(data.data as Record<string, unknown>, 'empresas_hero');
      return data.data as EmpresasHeroContent;
    },
    FALLBACK_EMPRESAS_HERO
  );
}

export async function getCostProblemContent(): Promise<EmpresasCostProblemContent> {
  return getCached<EmpresasCostProblemContent>(
    'site_content:empresas_cost_problem',
    async () => {
      const { data, error } = await supabase
        .from('site_content')
        .select('data')
        .eq('section', 'empresas_cost_problem')
        .single();

      if (error || !data?.data) throw error || new Error('No empresas_cost_problem data');
      const raw = data.data as Record<string, unknown>;
      validateStringFields(raw, 'empresas_cost_problem');
      return {
        ...raw,
        bulletPoints: normalizeStringArray(raw.bulletPoints),
      } as EmpresasCostProblemContent;
    },
    FALLBACK_EMPRESAS_COST_PROBLEM
  );
}

export async function getValuePropositionContent(): Promise<EmpresasValuePropositionContent> {
  return getCached<EmpresasValuePropositionContent>(
    'site_content:empresas_value_prop',
    async () => {
      const { data, error } = await supabase
        .from('site_content')
        .select('data')
        .eq('section', 'empresas_value_prop')
        .single();

      if (error || !data?.data) throw error || new Error('No empresas_value_prop data');
      const raw = data.data as Record<string, unknown>;
      validateStringFields(raw, 'empresas_value_prop');
      return {
        ...raw,
        points: normalizeArray<EmpresasValuePropositionContent['points'][number]>(raw.points),
      } as EmpresasValuePropositionContent;
    },
    FALLBACK_EMPRESAS_VALUE_PROP
  );
}

export async function getBenefitCardsContent(): Promise<EmpresasBenefitCardsContent> {
  return getCached<EmpresasBenefitCardsContent>(
    'site_content:empresas_benefit_cards',
    async () => {
      const { data, error } = await supabase
        .from('site_content')
        .select('data')
        .eq('section', 'empresas_benefit_cards')
        .single();

      if (error || !data?.data) throw error || new Error('No empresas_benefit_cards data');
      const raw = data.data as Record<string, unknown>;
      validateStringFields(raw, 'empresas_benefit_cards');
      return {
        ...raw,
        cards: normalizeArray<EmpresasBenefitCardsContent['cards'][number]>(raw.cards),
      } as EmpresasBenefitCardsContent;
    },
    FALLBACK_EMPRESAS_BENEFIT_CARDS
  );
}

export async function getProcessStepsContent(): Promise<EmpresasProcessContent> {
  return getCached<EmpresasProcessContent>(
    'site_content:empresas_process',
    async () => {
      const { data, error } = await supabase
        .from('site_content')
        .select('data')
        .eq('section', 'empresas_process')
        .single();

      if (error || !data?.data) throw error || new Error('No empresas_process data');
      const raw = data.data as Record<string, unknown>;
      validateStringFields(raw, 'empresas_process');
      return {
        ...raw,
        steps: normalizeArray<EmpresasProcessContent['steps'][number]>(raw.steps),
      } as EmpresasProcessContent;
    },
    FALLBACK_EMPRESAS_PROCESS
  );
}

export async function getWhatsIncludedContent(): Promise<EmpresasChecklistContent> {
  return getCached<EmpresasChecklistContent>(
    'site_content:empresas_whats_included',
    async () => {
      const { data, error } = await supabase
        .from('site_content')
        .select('data')
        .eq('section', 'empresas_whats_included')
        .single();

      if (error || !data?.data) throw error || new Error('No empresas_whats_included data');
      const raw = data.data as Record<string, unknown>;
      validateStringFields(raw, 'empresas_whats_included');
      return {
        ...raw,
        items: normalizeArray<EmpresasChecklistContent['items'][number]>(raw.items),
      } as EmpresasChecklistContent;
    },
    FALLBACK_EMPRESAS_WHATS_INCLUDED
  );
}

export async function getEmpresasFAQ(): Promise<{ pregunta: string; respuesta: string }[]> {
  return getCached<{ pregunta: string; respuesta: string }[]>(
    'site_content:empresas_faq',
    async () => {
      const { data, error } = await supabase
        .from('site_content')
        .select('data')
        .eq('section', 'empresas_faq')
        .single();

      if (error || !data?.data) throw error || new Error('No empresas_faq data');
      return data.data as { pregunta: string; respuesta: string }[];
    },
    FALLBACK_EMPRESAS_FAQ
  );
}

export async function getEmpresasContactContent(): Promise<EmpresasContactContent> {
  return getCached<EmpresasContactContent>(
    'site_content:empresas_contact',
    async () => {
      const { data, error } = await supabase
        .from('site_content')
        .select('data')
        .eq('section', 'empresas_contact')
        .single();

      if (error || !data?.data) throw error || new Error('No empresas_contact data');
      validateStringFields(data.data as Record<string, unknown>, 'empresas_contact');
      return data.data as EmpresasContactContent;
    },
    FALLBACK_EMPRESAS_CONTACT
  );
}

// ────────────────────────────────────────────────
// BLOG
// ────────────────────────────────────────────────

export async function getBlogCategories(): Promise<BlogCategory[]> {
  return getCached<BlogCategory[]>(
    'blog_categories',
    async () => {
      const { data, error } = await supabase
        .from('blog_categories')
        .select('*')
        .order('name', { ascending: true });

      if (error || !data) throw error || new Error('No blog_categories data');
      return data as BlogCategory[];
    },
    []
  );
}

interface GetPublishedPostsOptions {
  page?: number;
  perPage?: number;
  categorySlug?: string;
  query?: string;
}

export async function getPublishedPosts(
  options: GetPublishedPostsOptions = {}
): Promise<PaginatedPosts> {
  const { page = 1, perPage = 10, categorySlug, query } = options;
  const cacheKey = `blog_posts:${page}:${perPage}:${categorySlug ?? ''}:${query ?? ''}`;

  return getCached<PaginatedPosts>(
    cacheKey,
    async () => {
      const categoryJoin = categorySlug ? 'blog_categories!inner' : 'blog_categories';
      let q = supabase
        .from('blog_posts')
        .select(`id, slug, title, excerpt, cover_image_url, author_name, published_at, status, category_id, category:${categoryJoin}(id, name, slug)`, { count: 'exact' })
        .eq('status', 'published')
        .order('published_at', { ascending: false });

      if (categorySlug) {
        q = q.eq('category.slug', categorySlug);
      }
      if (query) {
        q = q.textSearch('search_vector', query, { type: 'websearch', config: 'spanish' });
      }

      const from = (page - 1) * perPage;
      const { data, error, count } = await q.range(from, from + perPage - 1);

      if (error || !data) throw error || new Error('No blog_posts data');
      return {
        posts: data as unknown as BlogPostWithCategory[],
        total: count ?? data.length,
        page,
        perPage,
      };
    },
    { posts: [], total: 0, page, perPage }
  );
}

export async function getPostBySlug(slug: string): Promise<BlogPostWithCategory | null> {
  return getCached<BlogPostWithCategory | null>(
    `blog_post:${slug}`,
    async () => {
      const { data, error } = await supabase
        .from('blog_posts')
        .select('*, category:blog_categories(*)')
        .eq('slug', slug)
        .eq('status', 'published')
        .maybeSingle();

      if (error) throw error;
      return data as unknown as BlogPostWithCategory | null;
    },
    null
  );
}

export async function getRelatedPosts(
  postId: string,
  categoryId: string | null,
  limit = 3
): Promise<BlogPostWithCategory[]> {
  if (!categoryId) return [];

  return getCached<BlogPostWithCategory[]>(
    `blog_related:${categoryId}:${postId}`,
    async () => {
      const { data, error } = await supabase
        .from('blog_posts')
        .select('id, slug, title, excerpt, cover_image_url, author_name, published_at, status, category_id, category:blog_categories(id, name, slug)')
        .eq('status', 'published')
        .eq('category_id', categoryId)
        .neq('id', postId)
        .order('published_at', { ascending: false })
        .limit(limit);

      if (error || !data) throw error || new Error('No related posts data');
      return data as unknown as BlogPostWithCategory[];
    },
    []
  );
}

export interface Comuna {
  id: number;
  nombre: string;
  activa: boolean;
  region: string;
  radiacion_ghi: number | string;
  tarifa_est: number | string;
}

export async function getComunas(): Promise<Comuna[]> {
  return getCached<Comuna[]>(
    'comunas:activas',
    async () => {
      const { data, error } = await supabase
        .from('comunas')
        .select('id, nombre, activa, region, radiacion_ghi, tarifa_est')
        .eq('activa', true)
        .order('nombre', { ascending: true });

      if (error || !data) throw error || new Error('No comunas data');
      return data as Comuna[];
    },
    []
  );
}

// ────────────────────────────────────────────────
// EXPORTED FOR TESTING
// ────────────────────────────────────────────────
export { normalizeArray, normalizeStringArray, validateStringFields };
