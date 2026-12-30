import React, { useEffect, useState } from 'react';
import {
  Clapperboard,
  Edit3,
  Eye,
  EyeOff,
  ImagePlus,
  MessageCircle,
  Plus,
  Trash2,
  Video,
} from 'lucide-react';
import {
  collection,
  db,
  getLocalMediaUrl,
  limit,
  onSnapshot,
  orderBy,
  query,
} from '../../services/localDb';
import {
  deleteBlogPost,
  saveBlogPost,
  toggleBlogPostActive,
} from '../../services/firestoreService';
import { buildWaMeLink } from '../../services/whatsappService';
import {
  BLOG_CATEGORY_LABELS,
  BLOG_FIXED_AUTHOR,
  BlogLead,
  BlogMediaType,
  BlogPost,
  BlogPostCategory,
} from '../../types';

const AdminMediaPreview: React.FC<{ post: BlogPost }> = ({ post }) => {
  const [url, setUrl] = useState<string>(post.mediaUrl || '');

  useEffect(() => {
    let active = true;
    if (post.mediaUrl) {
      setUrl(post.mediaUrl);
      return;
    }
    if (post.mediaStoragePath) {
      getLocalMediaUrl(post.mediaStoragePath)
        .then((u) => {
          if (active && u) setUrl(u);
        })
        .catch(() => {});
    } else {
      setUrl('');
    }
    return () => {
      active = false;
    };
  }, [post.mediaUrl, post.mediaStoragePath]);

  if (!url) {
    return (
      <div className="flex h-24 w-16 shrink-0 items-center justify-center rounded-lg bg-neutral-100 text-neutral-400">
        {post.mediaType === 'video' ? <Video className="h-5 w-5" /> : <ImagePlus className="h-5 w-5" />}
      </div>
    );
  }

  if (post.mediaType === 'video') {
    return (
      <video
        src={url}
        muted
        playsInline
        className="h-24 w-16 shrink-0 rounded-lg bg-black object-cover"
      />
    );
  }

  return (
    <img
      src={url}
      alt={post.title}
      className="h-24 w-16 shrink-0 rounded-lg object-cover border border-neutral-200"
    />
  );
};

export const BlogManagerModule: React.FC = () => {
  const [posts, setPosts] = useState<BlogPost[]>([]);
  const [leads, setLeads] = useState<BlogLead[]>([]);

  const [editingPost, setEditingPost] = useState<BlogPost | null>(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<BlogPostCategory>('equipo_venta');
  const [offerPrice, setOfferPrice] = useState('');
  const [description, setDescription] = useState('');
  const [mediaType, setMediaType] = useState<BlogMediaType>('video');
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const [mediaUrl, setMediaUrl] = useState('');
  const [active, setActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const unsubPosts = onSnapshot(
      query(collection(db, 'blogPosts'), limit(100)),
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as BlogPost)
          .sort((a, b) => (b.sortOrder || 0) - (a.sortOrder || 0));
        setPosts(list);
      },
      () => {},
    );

    const unsubLeads = onSnapshot(
      query(collection(db, 'blogLeads'), orderBy('createdAt', 'desc'), limit(200)),
      (snap) => setLeads(snap.docs.map((d) => d.data() as BlogLead)),
      () => {},
    );

    return () => {
      unsubPosts();
      unsubLeads();
    };
  }, []);

  const resetForm = () => {
    setEditingPost(null);
    setTitle('');
    setCategory('equipo_venta');
    setOfferPrice('');
    setDescription('');
    setMediaType('video');
    setMediaFile(null);
    setMediaUrl('');
    setActive(true);
    setError(null);
  };

  const startEdit = (post: BlogPost) => {
    setEditingPost(post);
    setTitle(post.title);
    setCategory(post.category);
    setOfferPrice(post.offerPrice || '');
    setDescription(post.description);
    setMediaType(post.mediaType);
    setMediaFile(null);
    setMediaUrl(post.mediaUrl || '');
    setActive(post.active);
    setFeedback(null);
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    if (!title.trim() || !description.trim()) {
      setError('Ingresa título y explicación de la oferta.');
      return;
    }
    if (!mediaFile && !mediaUrl.trim() && !editingPost?.mediaStoragePath) {
      setError('Sube una foto o video tipo Reel, o pega un enlace directo al archivo.');
      return;
    }

    setSaving(true);
    try {
      await saveBlogPost({
        id: editingPost?.id,
        title,
        category,
        offerPrice,
        description,
        mediaType,
        mediaFile,
        mediaUrl: mediaUrl.trim() || undefined,
        existingStoragePath: editingPost?.mediaStoragePath,
        active,
        sortOrder: editingPost?.sortOrder,
      });
      setFeedback(
        editingPost
          ? 'Publicación actualizada · Autor: Hecho por talleres Medina.'
          : 'Publicación agregada al Blog y Ofertas · Autor: Hecho por talleres Medina.',
      );
      resetForm();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar la publicación.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Form: Only Admin Can Create / Edit */}
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="xl:col-span-5 rounded-xl border border-neutral-200 bg-white p-6 space-y-4 h-fit"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-neutral-950 flex items-center gap-2">
              <Clapperboard className="w-4 h-4" />
              {editingPost ? 'Editar publicación / Reel' : 'Nueva publicación / Reel'}
            </h2>
            {editingPost && (
              <button
                type="button"
                onClick={resetForm}
                className="text-xs font-semibold text-neutral-600 underline"
              >
                Cancelar
              </button>
            )}
          </div>

          <p className="text-xs text-neutral-600">
            Autor fijo (sin fecha visible): <strong className="text-neutral-900">{BLOG_FIXED_AUTHOR}</strong>
          </p>

          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">{error}</div>
          )}
          {feedback && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">{feedback}</div>
          )}

          <div>
            <label className="block text-xs font-semibold text-neutral-700 mb-1">Título de la oferta</label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ej. Recta Industrial Juki en oferta"
              className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-neutral-700 mb-1">Categoría</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as BlogPostCategory)}
                className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm"
              >
                {(Object.entries(BLOG_CATEGORY_LABELS) as Array<[BlogPostCategory, string]>).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-neutral-700 mb-1">Precio o promoción (opcional)</label>
              <input
                type="text"
                value={offerPrice}
                onChange={(e) => setOfferPrice(e.target.value)}
                placeholder="Ej. $8,500 MXN / -20%"
                className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-neutral-700 mb-1">Explicación</label>
            <textarea
              required
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Explica qué incluye el equipo o servicio en oferta..."
              className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-semibold text-neutral-700">Tipo de archivo</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setMediaType('video');
                  setMediaFile(null);
                }}
                className={`flex items-center justify-center gap-2 rounded-lg border py-2 text-xs font-semibold ${
                  mediaType === 'video'
                    ? 'border-neutral-950 bg-neutral-950 text-white'
                    : 'border-neutral-300 text-neutral-700 hover:bg-neutral-50'
                }`}
              >
                <Video className="w-3.5 h-3.5" />
                Video tipo Reel
              </button>
              <button
                type="button"
                onClick={() => {
                  setMediaType('photo');
                  setMediaFile(null);
                }}
                className={`flex items-center justify-center gap-2 rounded-lg border py-2 text-xs font-semibold ${
                  mediaType === 'photo'
                    ? 'border-neutral-950 bg-neutral-950 text-white'
                    : 'border-neutral-300 text-neutral-700 hover:bg-neutral-50'
                }`}
              >
                <ImagePlus className="w-3.5 h-3.5" />
                Fotografía
              </button>
            </div>
          </div>

          <div>
            <label className="flex items-center gap-2 rounded-lg border border-dashed border-neutral-300 bg-neutral-50 p-3 text-xs text-neutral-700 cursor-pointer hover:border-neutral-500">
              {mediaType === 'video' ? <Video className="w-4 h-4" /> : <ImagePlus className="w-4 h-4" />}
              <span className="truncate">
                {mediaFile
                  ? mediaFile.name
                  : mediaType === 'video'
                    ? 'Subir video vertical (MP4 / WebM / MOV)'
                    : 'Subir fotografía (JPG / PNG / WebP)'}
              </span>
              <input
                type="file"
                accept={mediaType === 'video' ? 'video/*' : 'image/*'}
                className="hidden"
                onChange={(e) => setMediaFile(e.target.files?.[0] || null)}
              />
            </label>
          </div>

          <div>
            <label className="block text-xs font-semibold text-neutral-700 mb-1">
              O enlace directo a {mediaType === 'video' ? 'video MP4' : 'imagen'} (opcional)
            </label>
            <input
              type="url"
              value={mediaUrl}
              onChange={(e) => setMediaUrl(e.target.value)}
              placeholder="https://..."
              className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-xs font-mono"
            />
          </div>

          <label className="flex items-center gap-2 text-xs text-neutral-800 cursor-pointer">
            <input
              type="checkbox"
              checked={active}
              onChange={(e) => setActive(e.target.checked)}
              className="rounded border-neutral-300"
            />
            Visible en el Blog y Ofertas
          </label>

          <button
            type="submit"
            disabled={saving}
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-neutral-950 py-2.5 text-sm font-semibold text-white hover:bg-neutral-800 disabled:opacity-50"
          >
            <Plus className="w-4 h-4" />
            {saving ? 'Guardando...' : editingPost ? 'Actualizar publicación' : 'Publicar oferta'}
          </button>
        </form>

        {/* Published Items List & Private WhatsApp Leads */}
        <div className="xl:col-span-7 space-y-6">
          <div className="rounded-xl border border-neutral-200 bg-white p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-neutral-950">
                Publicaciones del Blog ({posts.length})
              </h2>
              <span className="text-xs text-neutral-500">Sin fechas visibles</span>
            </div>

            {posts.length === 0 ? (
              <p className="text-sm text-neutral-500">
                Aún no has subido fotos o videos propios. Mientras tanto el blog muestra las 2 tarjetas editoriales base de Talleres Medina.
              </p>
            ) : (
              <div className="divide-y divide-neutral-200">
                {posts.map((post) => (
                  <div key={post.id} className="flex items-start justify-between gap-4 py-3.5">
                    <div className="flex items-start gap-3 min-w-0">
                      <AdminMediaPreview post={post} />
                      <div className="space-y-1 min-w-0">
                        <p className="text-sm font-bold text-neutral-950 truncate">{post.title}</p>
                        <p className="text-xs text-neutral-600">
                          {BLOG_CATEGORY_LABELS[post.category]}
                          {post.offerPrice ? ` · ${post.offerPrice}` : ''}
                          {' · '}
                          {post.mediaType === 'video' ? 'Video Reel' : 'Foto'}
                        </p>
                        <p className="text-xs text-neutral-500 line-clamp-2">{post.description}</p>
                        <p className="text-[11px] font-medium text-neutral-700">{BLOG_FIXED_AUTHOR}</p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void toggleBlogPostActive(post.id, !post.active)}
                        title={post.active ? 'Ocultar publicación' : 'Mostrar publicación'}
                        className="rounded-lg border border-neutral-200 p-2 text-neutral-700 hover:bg-neutral-100"
                      >
                        {post.active ? <Eye className="w-4 h-4 text-emerald-700" /> : <EyeOff className="w-4 h-4 text-neutral-400" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => startEdit(post)}
                        title="Editar publicación"
                        className="rounded-lg border border-neutral-200 p-2 text-neutral-700 hover:bg-neutral-100"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void deleteBlogPost(post)}
                        title="Eliminar publicación"
                        className="rounded-lg border border-red-200 p-2 text-red-600 hover:bg-red-50"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-neutral-200 bg-white p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-neutral-950 flex items-center gap-2">
                <MessageCircle className="w-4 h-4 text-emerald-700" />
                Contactos WhatsApp registrados ({leads.length})
              </h2>
              <span className="text-xs text-neutral-500">Privado · solo tú los ves</span>
            </div>

            {leads.length === 0 ? (
              <p className="text-sm text-neutral-500">
                Aquí aparecerán los números de WhatsApp de quienes se registren para entrar a tu Blog y Ofertas.
              </p>
            ) : (
              <div className="divide-y divide-neutral-200 max-h-80 overflow-y-auto">
                {leads.map((lead) => (
                  <div key={lead.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs">
                    <div className="space-y-0.5">
                      <p className="font-semibold text-neutral-950">
                        {lead.name || 'Visitante'} · <span className="font-mono tabular-nums">{lead.whatsapp}</span>
                      </p>
                      {lead.interestedPostTitle && (
                        <p className="text-emerald-700 font-medium">Interés en: {lead.interestedPostTitle}</p>
                      )}
                    </div>
                    <a
                      href={buildWaMeLink(
                        lead.whatsapp,
                        lead.interestedPostTitle
                          ? `Hola${lead.name ? ` ${lead.name}` : ''}, te escribimos de Talleres Medina respecto a la oferta "${lead.interestedPostTitle}".`
                          : `Hola${lead.name ? ` ${lead.name}` : ''}, gracias por registrarte en las Ofertas y Reels de Talleres Medina. ¿Qué equipo o servicio te interesa?`,
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 whitespace-nowrap"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      Responder por WhatsApp
                    </a>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
