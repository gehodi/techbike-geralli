import { useState, useEffect, useRef } from 'react'
import { hoyLocal } from '../utils/fechas'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { Edit, X, Search, Eye, Package, Ban, Save, Plus, Wrench, CheckCircle, AlertTriangle, Lock, Camera, Shield, RefreshCw, Clock, Flame, Pause, Play } from 'lucide-react'
import toast from 'react-hot-toast'
import ModalDetalle from '../components/ModalDetalle'
import ControlesPaginacion from '../components/ControlesPaginacion'
import { programarOrden, reprogramarOrden, liberarProgramacion, previewPromesa, pausarOrden, reanudarOrden, minutosDeOrden } from '../utils/scheduler'
import type { ResultadoProgramacion } from '../utils/scheduler'

interface OrdenServicio {
  id: number
  numero_orden: string
  bicicleta_adquirida_id: number
  bicicleta_codigo: string
  bicicleta_info: string
  bicicleta_foto?: string
  mecanico_id: number
  mecanico_nombre: string
  estado: string
  diagnostico: string
  trabajo_realizado: string
  costo_estimado: number
  costo_real: number
  fecha_ingreso: string
  fecha_entrega_estimada: string
  fecha_entrega_real: string
  notas: string
  detalles_requeridos: string
  fecha_registro: string
  tipo_orden: string
  prioridad?: number
  descripcion_interna?: string | null
  reclamacion_garantia_id?: number
  numero_reclamacion?: string
  motivo_suspension?: string | null
  suspendida_desde?: string | null
  minutos_avance_registrado?: number
}
interface Servicio {
  id: number
  nombre: string
  costo_mano_obra: number
  tiempo_preparacion_min: number
  tiempo_ejecucion_min: number
  tiempo_limpieza_min: number
}
interface ItemInventario { id: number; nombre: string; stock_actual: number; stock_reservado: number; precio_compra: number }
interface BicicletaUsada { id: number; codigo_inventario: string; marca: string; modelo: string }
interface DetalleItem {
  id: string | number
  tipo: 'servicio' | 'repuesto'
  servicio_id?: number
  item_inventario_id?: number
  nombre: string
  descripcion: string
  cantidad: number
  cantidad_usada?: number
  cantidad_dañada?: number
  precio_unitario: number
  subtotal: number
  estado_item?: string
  esNuevo?: boolean
}
interface Mecanico { id: number; nombres: string; apellidos: string }
interface OrdenIndex { id: number; numero_orden: string; tipo_orden: string }

export default function OrdenesInternas() {
  const navigate = useNavigate()
  const formRef = useRef<HTMLDivElement>(null)
  const [ordenes, setOrdenes] = useState<OrdenServicio[]>([])
  const [ordenesIndex, setOrdenesIndex] = useState<OrdenIndex[]>([])
  const [mecanicos, setMecanicos] = useState<Mecanico[]>([])
  const [servicios, setServicios] = useState<Servicio[]>([])
  const [inventario, setInventario] = useState<ItemInventario[]>([])
  const [bicicletasUsadas, setBicicletasUsadas] = useState<BicicletaUsada[]>([])
  const [loading, setLoading] = useState(true)
  const [showForm, setShowForm] = useState(false)
  const [editingId, setEditingId] = useState<number | null>(null)
  const [searchTerm, setSearchTerm] = useState('')
  const [modalDetalle, setModalDetalle] = useState<OrdenServicio | null>(null)
  const [detalleServicios, setDetalleServicios] = useState<DetalleItem[]>([])
  const [detalleRepuestos, setDetalleRepuestos] = useState<DetalleItem[]>([])
  const [nuevoServicio, setNuevoServicio] = useState({ servicio_id: '', cantidad: '1' })
  const [nuevoRepuesto, setNuevoRepuesto] = useState({ item_id: '', cantidad: '1' })
  const [showCompletionModal, setShowCompletionModal] = useState(false)
  const [completionOrdenId, setCompletionOrdenId] = useState<number | null>(null)
  const [completionData, setCompletionData] = useState<Record<string, { usada: number, dañada: number }>>({})
  const [completandoOrden, setCompletandoOrden] = useState(false)
  const [filtroTipo, setFiltroTipo] = useState<string>('todas')
  const [paginaActual, setPaginaActual] = useState(1)
  const [registrosPorPagina, setRegistrosPorPagina] = useState(25)
  const [totalRegistros, setTotalRegistros] = useState(0)
  const [promesaPreview, setPromesaPreview] = useState<ResultadoProgramacion | null>(null)
  const [calculandoPromesa, setCalculandoPromesa] = useState(false)

  // Estados del modal de Pausa (con total, tope y pendiente en verde)
  const [showPausarModal, setShowPausarModal] = useState(false)
  const [pausarOrdenId, setPausarOrdenId] = useState<number | null>(null)
  const [pausarMotivo, setPausarMotivo] = useState('')
  const [pausarAvance, setPausarAvance] = useState(0)
  const [pausarTotalMin, setPausarTotalMin] = useState(0)
  const [pausandoOrden, setPausandoOrden] = useState(false)

  const [formData, setFormData] = useState({
    numero_orden: '', bicicleta_adquirida_id: '', mecanico_id: '',
    estado: 'Pendiente', diagnostico: '', trabajo_realizado: '',
    costo_estimado: '', costo_real: '', fecha_ingreso: '',
    fecha_entrega_estimada: '', fecha_entrega_real: '', notas: '',
    descripcion_interna: '', es_urgente: false
  })

  useEffect(() => {
    fetchMecanicos(); fetchServicios(); fetchInventario(); fetchBicicletasUsadas(); fetchOrdenesIndex()
  }, [])

  useEffect(() => {
    fetchOrdenes()
  }, [paginaActual, registrosPorPagina, searchTerm, ordenesIndex, filtroTipo])

  useEffect(() => {
    if (!showForm) { setPromesaPreview(null); return }
    const t = setTimeout(async () => {
      const lineas = detalleServicios.filter(s => s.servicio_id).map(s => ({ servicio_id: s.servicio_id as number, cantidad: s.cantidad }))
      if (lineas.length === 0) { setPromesaPreview(null); return }
      setCalculandoPromesa(true)
      const prioridad = formData.es_urgente ? 3 : 4
      const r = await previewPromesa(lineas, prioridad, servicios)
      setPromesaPreview(r)
      setCalculandoPromesa(false)
    }, 400)
    return () => clearTimeout(t)
  }, [detalleServicios, showForm, servicios, formData.es_urgente])

  async function fetchOrdenesIndex() {
    try {
      const { data, error } = await supabase
        .from('ordenes_servicio')
        .select('id, numero_orden, tipo_orden')
        .in('tipo_orden', ['interna_bicicleta_usada', 'garantia'])
      if (error) throw error
      const index = (data || []).map((o: any) => ({
        id: o.id,
        numero_orden: o.numero_orden,
        tipo_orden: o.tipo_orden
      }))
      setOrdenesIndex(index)
    } catch (error: any) {
      console.error('Error cargando índice de órdenes:', error)
    }
  }

  async function fetchBicicletasUsadas() {
    const { data } = await supabase
      .from('bicicletas_adquiridas')
      .select('id, codigo_inventario, marca, modelo, foto_url')
      .in('estado', ['adquirida', 'en_reparacion'])
      .order('codigo_inventario')
    setBicicletasUsadas(data || [])
  }

  async function fetchOrdenes() {
    try {
      setLoading(true)
      let orString = ''
      if (searchTerm) {
        const term = `%${searchTerm}%`
        const partes = [`numero_orden.ilike.${term}`, `estado.ilike.${term}`]
        if (/^\d+$/.test(searchTerm.trim())) partes.push(`id.eq.${searchTerm.trim()}`)
        const idsCoincidentes = ordenesIndex
          .filter(o => o.numero_orden.toLowerCase().includes(searchTerm.toLowerCase()))
          .map(o => o.id)
        if (idsCoincidentes.length > 0) partes.push(`id.in.(${idsCoincidentes.join(',')})`)
        orString = partes.join(',')
      }
      let countQuery = supabase.from('ordenes_servicio').select('*', { count: 'exact', head: true })
        .in('tipo_orden', ['interna_bicicleta_usada', 'garantia'])

      if (filtroTipo === 'pausadas') {
        countQuery = countQuery.eq('estado', 'Suspendida')
      } else {
        countQuery = countQuery.neq('estado', 'Suspendida')
      }

      if (orString) countQuery = countQuery.or(orString)
      const { count, error: countError } = await countQuery
      if (countError) throw countError
      setTotalRegistros(count || 0)
      const from = (paginaActual - 1) * registrosPorPagina
      const to = from + registrosPorPagina - 1
      let query = supabase
        .from('ordenes_servicio')
        .select(`
          *,
          bicicletas_adquiridas(codigo_inventario, marca, modelo, foto_url),
          mecanicos(nombres, apellidos),
          reclamaciones_garantia(id, numero_reclamacion, garantias(bicicletas_adquiridas(codigo_inventario, marca, modelo)))
        `)
        .in('tipo_orden', ['interna_bicicleta_usada', 'garantia'])
        .order('fecha_ingreso', { ascending: false })
        .range(from, to)

      if (filtroTipo === 'pausadas') {
        query = query.eq('estado', 'Suspendida')
      } else {
        query = query.neq('estado', 'Suspendida')
      }

      if (orString) query = query.or(orString)
      const { data, error } = await query
      if (error) throw error
      const procesadas = data?.map((o: any) => {
        const esGarantia = o.tipo_orden === 'garantia'
        const biciDesdeReclamacion = o.reclamaciones_garantia?.garantias?.bicicletas_adquiridas
        const biciDirecta = o.bicicletas_adquiridas
        return {
          ...o,
          bicicleta_codigo: esGarantia
            ? (biciDesdeReclamacion?.codigo_inventario || 'N/A')
            : (biciDirecta?.codigo_inventario || ''),
          bicicleta_info: esGarantia
            ? (biciDesdeReclamacion ? `${biciDesdeReclamacion.marca} ${biciDesdeReclamacion.modelo}` : 'Garantía')
            : (biciDirecta ? `${biciDirecta.marca} ${biciDirecta.modelo}` : (o.descripcion_interna || 'Sin bicicleta')),
          bicicleta_foto: esGarantia
            ? (biciDesdeReclamacion?.foto_url || null)
            : (biciDirecta?.foto_url || null),
          mecanico_nombre: o.mecanicos ? `${o.mecanicos.nombres} ${o.mecanicos.apellidos}` : 'Sin asignar',
          numero_reclamacion: o.reclamaciones_garantia?.numero_reclamacion || null
        }
      }) || []
      let filtradas = procesadas
      if (filtroTipo === 'interna') {
        filtradas = procesadas.filter(o => o.tipo_orden === 'interna_bicicleta_usada')
      } else if (filtroTipo === 'garantia') {
        filtradas = procesadas.filter(o => o.tipo_orden === 'garantia')
      }
      setOrdenes(filtradas)
      if (data && data.length === 0 && paginaActual > 1) setPaginaActual(1)
    } catch (error: any) {
      toast.error('Error al cargar: ' + error.message)
    } finally {
      setLoading(false)
    }
  }

  async function fetchMecanicos() {
    const { data } = await supabase.from('mecanicos').select('id, nombres, apellidos').order('apellidos')
    setMecanicos(data || [])
  }

  async function fetchServicios() {
    const { data } = await supabase.from('servicios').select('id, nombre, costo_mano_obra, tiempo_preparacion_min, tiempo_ejecucion_min, tiempo_limpieza_min').eq('activo', true).order('nombre')
    setServicios(data || [])
  }

  async function fetchInventario() {
    const { data } = await supabase.from('inventario').select('id, nombre, stock_actual, stock_reservado, precio_compra').eq('estado', 'disponible').order('nombre')
    setInventario(data || [])
  }

  async function fetchDetalleOrden(ordenId: number) {
    try {
      const { data, error } = await supabase.from('detalle_ordenes_servicio').select('*').eq('orden_id', ordenId)
      if (error) throw error
      setDetalleServicios((data || []).filter((d: any) => d.tipo === 'servicio').map((d: any) => ({
        id: d.id, tipo: 'servicio' as const, servicio_id: d.servicio_id,
        nombre: d.descripcion || 'Servicio', descripcion: d.descripcion || '',
        cantidad: d.cantidad, cantidad_usada: d.cantidad_usada, cantidad_dañada: d.cantidad_dañada,
        precio_unitario: d.precio_unitario, subtotal: d.subtotal, estado_item: d.estado_item, esNuevo: false
      })))
      setDetalleRepuestos((data || []).filter((d: any) => d.tipo === 'repuesto').map((d: any) => ({
        id: d.id, tipo: 'repuesto' as const, item_inventario_id: d.item_inventario_id,
        nombre: d.descripcion || 'Repuesto', descripcion: d.descripcion || '',
        cantidad: d.cantidad, cantidad_usada: d.cantidad_usada, cantidad_dañada: d.cantidad_dañada,
        precio_unitario: d.precio_unitario, subtotal: d.subtotal, estado_item: d.estado_item, esNuevo: false
      })))
    } catch (error: any) {
      console.error('Error cargando detalle:', error)
    }
  }

  function agregarServicio() {
    if (!nuevoServicio.servicio_id) { toast.error('Seleccione un servicio'); return }
    const servicio = servicios.find(s => s.id === parseInt(nuevoServicio.servicio_id))
    if (!servicio) return
    const cantidad = parseInt(nuevoServicio.cantidad) || 1
    setDetalleServicios([...detalleServicios, {
      id: `s-${Date.now()}`, tipo: 'servicio', servicio_id: servicio.id, nombre: servicio.nombre,
      descripcion: servicio.nombre, cantidad, precio_unitario: servicio.costo_mano_obra, subtotal: cantidad * servicio.costo_mano_obra, esNuevo: true
    }])
    setNuevoServicio({ servicio_id: '', cantidad: '1' })
  }

  function agregarRepuesto() {
    if (!nuevoRepuesto.item_id) { toast.error('Seleccione un repuesto'); return }
    const itemInv = inventario.find(i => i.id === parseInt(nuevoRepuesto.item_id))
    if (!itemInv) return
    const cantidad = parseInt(nuevoRepuesto.cantidad) || 1
    const stockDisponible = itemInv.stock_actual - (itemInv.stock_reservado || 0)
    if (cantidad > stockDisponible) { toast.error(`Stock insuficiente. Disponible: ${stockDisponible}`); return }
    setDetalleRepuestos([...detalleRepuestos, {
      id: `r-${Date.now()}`, tipo: 'repuesto', item_inventario_id: itemInv.id, nombre: itemInv.nombre,
      descripcion: itemInv.nombre, cantidad, precio_unitario: itemInv.precio_compra, subtotal: cantidad * itemInv.precio_compra, esNuevo: true
    }])
    setNuevoRepuesto({ item_id: '', cantidad: '1' })
  }

  function eliminarServicio(id: string | number) { setDetalleServicios(detalleServicios.filter(i => i.id !== id)) }
  function eliminarRepuesto(id: string | number) { setDetalleRepuestos(detalleRepuestos.filter(i => i.id !== id)) }

  const totalServicios = detalleServicios.reduce((sum, i) => sum + i.subtotal, 0)
  const totalRepuestos = detalleRepuestos.reduce((sum, i) => sum + i.subtotal, 0)
  const granTotal = totalServicios + totalRepuestos

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (formData.estado === 'Completada' && !formData.mecanico_id) {
      toast.error('Una orden en estado Completada debe tener mecánico asignado. Selecciona el mecánico antes de guardar.')
      return
    }
    if (!formData.bicicleta_adquirida_id && !formData.descripcion_interna.trim()) {
      toast.error('Describe el objeto o trabajo (ej. rueda delantera 26") o selecciona una bicicleta del inventario.')
      return
    }
    try {
      const data: any = {
        bicicleta_adquirida_id: formData.bicicleta_adquirida_id ? parseInt(formData.bicicleta_adquirida_id) : null,
        mecanico_id: formData.mecanico_id ? parseInt(formData.mecanico_id) : null,
        estado: formData.estado,
        diagnostico: formData.diagnostico || null,
        trabajo_realizado: formData.trabajo_realizado || null,
        costo_estimado: granTotal > 0 ? granTotal : (formData.costo_estimado ? parseFloat(formData.costo_estimado) : null),
        costo_real: formData.costo_real ? parseFloat(formData.costo_real) : null,
        fecha_ingreso: formData.fecha_ingreso,
        fecha_entrega_estimada: formData.fecha_entrega_estimada || null,
        fecha_entrega_real: formData.fecha_entrega_real || null,
        notas: formData.notas || null,
        descripcion_interna: formData.descripcion_interna.trim() || null,
        tipo_orden: 'interna_bicicleta_usada',
        precios_a_costo: true,
        prioridad: formData.es_urgente ? 3 : 4
      }
      if (!editingId) {
        data.numero_orden = ''
      }
      let ordenId: number = editingId ?? 0
      if (editingId) {
        const { error } = await supabase.from('ordenes_servicio').update(data).eq('id', editingId)
        if (error) throw error
        const { data: detallesActuales } = await supabase.from('detalle_ordenes_servicio').select('*').eq('orden_id', editingId)
        for (const rep of (detallesActuales || []).filter((d: any) => d.tipo === 'repuesto')) {
          const { data: itemActual } = await supabase.from('inventario').select('stock_reservado').eq('id', rep.item_inventario_id).single()
          if (itemActual) {
            await supabase.from('inventario').update({ stock_reservado: Math.max(0, (itemActual.stock_reservado || 0) - rep.cantidad) }).eq('id', rep.item_inventario_id)
          }
        }
        await supabase.from('detalle_ordenes_servicio').delete().eq('orden_id', editingId)
      } else {
        const { data: nuevaOrden, error } = await supabase.from('ordenes_servicio').insert([data]).select().single()
        if (error) throw error
        ordenId = nuevaOrden.id
        toast.success(`Orden interna registrada`)
        if (formData.bicicleta_adquirida_id) {
          await supabase.from('bicicletas_adquiridas').update({ estado: 'en_reparacion' }).eq('id', parseInt(formData.bicicleta_adquirida_id))
          fetchBicicletasUsadas()
        }
      }
      const todosLosDetalles = [
        ...detalleServicios.map(s => ({
          orden_id: ordenId, tipo: 'servicio', servicio_id: s.servicio_id,
          descripcion: s.nombre, cantidad: s.cantidad, precio_unitario: s.precio_unitario, subtotal: s.subtotal, estado_item: 'pendiente'
        })),
        ...detalleRepuestos.map(r => ({
          orden_id: ordenId, tipo: 'repuesto', item_inventario_id: r.item_inventario_id,
          descripcion: r.nombre, cantidad: r.cantidad, precio_unitario: r.precio_unitario, subtotal: r.subtotal, estado_item: 'reservado'
        }))
      ]
      if (todosLosDetalles.length > 0) {
        const { error: errorDetalles } = await supabase.from('detalle_ordenes_servicio').insert(todosLosDetalles)
        if (errorDetalles) throw errorDetalles
        for (const rep of detalleRepuestos) {
          const { data: itemActual } = await supabase.from('inventario').select('stock_actual, stock_reservado').eq('id', rep.item_inventario_id).single()
          if (itemActual) {
            await supabase.from('inventario').update({ stock_reservado: (itemActual.stock_reservado || 0) + rep.cantidad }).eq('id', rep.item_inventario_id)
          }
        }
      }
      // ✅ CIERRE 7: edición ya no dispara el motor sobre estados congelados
      if (editingId) {
        if (formData.estado === 'Pendiente') {
          const r = await reprogramarOrden(editingId, 'Edición de orden interna', formData.mecanico_id ? parseInt(formData.mecanico_id) : undefined)
          if (r.ok) toast.success(`Orden reprogramada: entrega ${r.fechaPrometida} con ${r.mecanicoNombre}`)
          else if (detalleServicios.length === 0) toast('Orden actualizada sin programar: agrega servicios y usa Reprogramar.')
          else toast.error(r.error || 'No se pudo reprogramar')
        } else if (formData.estado === 'En Proceso') {
          toast('Orden en proceso: su horario queda congelado y no se reacomoda.')
        }
      } else {
        const r = await programarOrden(ordenId, { mecanicoForzado: formData.mecanico_id ? parseInt(formData.mecanico_id) : undefined })
        if (r.ok) toast.success(`Orden programada: entrega ${r.fechaPrometida} con ${r.mecanicoNombre}`)
        else if (detalleServicios.length === 0) toast('Orden registrada sin programar: agrega servicios y usa Reprogramar.')
        else toast.error(r.error || 'No se pudo programar')
      }
      resetForm(); fetchOrdenes(); fetchInventario(); fetchOrdenesIndex()
    } catch (error: any) {
      toast.error('Error: ' + error.message)
    }
  }

  async function handleEdit(o: OrdenServicio) {
    if (o.estado === 'Completada') { toast.error('No se puede editar una orden completada'); return }
    if (o.estado === 'Suspendida') { toast.error('No se puede editar una orden pausada. Usa Reanudar primero.'); return }
    if (o.tipo_orden === 'garantia') { toast.error('Las órdenes de garantía no se editan desde aquí'); return }
    setFormData({
      numero_orden: o.numero_orden,
      bicicleta_adquirida_id: o.bicicleta_adquirida_id?.toString() || '',
      mecanico_id: o.mecanico_id?.toString() || '',
      estado: o.estado || 'Pendiente',
      diagnostico: o.diagnostico || '',
      trabajo_realizado: o.trabajo_realizado || '',
      costo_estimado: o.costo_estimado?.toString() || '',
      costo_real: o.costo_real?.toString() || '',
      fecha_ingreso: o.fecha_ingreso || '',
      fecha_entrega_estimada: o.fecha_entrega_estimada || '',
      fecha_entrega_real: o.fecha_entrega_real || '',
      notas: o.notas || '',
      descripcion_interna: o.descripcion_interna || '',
      es_urgente: (o.prioridad ?? 4) === 3
    })
    setEditingId(o.id); setShowForm(true); await fetchDetalleOrden(o.id)
    setTimeout(() => {
      formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }, 100)
  }

  async function handleCancelarOrden(id: number, numeroOrden: string) {
    if (!confirm(`¿Está seguro de CANCELAR la orden ${numeroOrden}?\n\nSe liberarán las reservas de inventario y su programación.`)) return
    try {
      const { data: detalles } = await supabase.from('detalle_ordenes_servicio').select('*').eq('orden_id', id).eq('tipo', 'repuesto')
      for (const rep of (detalles || [])) {
        const { data: itemActual } = await supabase.from('inventario').select('stock_reservado').eq('id', rep.item_inventario_id).single()
        if (itemActual) await supabase.from('inventario').update({ stock_reservado: Math.max(0, (itemActual.stock_reservado || 0) - rep.cantidad) }).eq('id', rep.item_inventario_id)
      }
      const { error } = await supabase.from('ordenes_servicio').update({ estado: 'Cancelada' }).eq('id', id)
      if (error) throw error
      await liberarProgramacion(id, 'Orden cancelada')
      toast.success(`Orden ${numeroOrden} cancelada y reservas liberadas`)
      fetchOrdenes(); fetchInventario(); fetchOrdenesIndex()
    } catch (error: any) {
      toast.error('Error al cancelar: ' + error.message)
    }
  }

  // ✅ CIERRE 2: guarda de Reprogramar en En Proceso (garantía ya NO está bloqueada: es orden normal)
  async function handleReprogramar(o: OrdenServicio) {
    if (o.estado === 'En Proceso') {
      toast.error('Orden en proceso: su horario está congelado y no se reprograma. Para mover su hueco hay que pausarla o cancelarla.')
      return
    }
    if (!confirm(`¿Reprogramar la orden ${o.numero_orden}?\n\nEl motor recalculará mecánico y fecha de entrega según la capacidad actual.`)) return
    const r = await reprogramarOrden(o.id, 'Reprogramación manual desde tabla')
    if (r.ok) toast.success(`Orden reprogramada: entrega ${r.fechaPrometida} con ${r.mecanicoNombre}`)
    else toast.error(r.error || 'No se pudo reprogramar')
    fetchOrdenes()
  }

  // ✅ CIERRE 5: modal con total, tope y pendiente en verde (garantía incluida: es orden normal)
  async function abrirModalPausar(orden: OrdenServicio) {
    const total = await minutosDeOrden(orden.id)
    setPausarTotalMin(total)
    setPausarOrdenId(orden.id)
    setPausarMotivo('')
    setPausarAvance(Math.min(orden.minutos_avance_registrado || 0, total))
    setShowPausarModal(true)
  }

  async function confirmarPausa() {
    if (!pausarOrdenId) return
    if (!pausarMotivo.trim()) { toast.error('Ingresa el motivo de la pausa'); return }
    setPausandoOrden(true)
    try {
      const avance = Math.max(0, Math.min(pausarAvance, pausarTotalMin))
      const r = await pausarOrden(pausarOrdenId, pausarMotivo, avance, 'sistema')
      if (r.ok) {
        toast.success(r.aviso || 'Orden pausada. Su hueco quedó libre para otras órdenes.')
        setShowPausarModal(false)
        fetchOrdenes()
      } else {
        toast.error(r.error || 'No se pudo pausar la orden')
      }
    } catch (error: any) {
      toast.error('Error al pausar: ' + error.message)
    } finally {
      setPausandoOrden(false)
    }
  }

  // ✅ Manejo de restanteCero al reanudar
  async function handleReanudar(o: OrdenServicio) {
    if (!confirm(`¿Reanudar la orden ${o.numero_orden}?\n\nEl motor la reinsertará en el calendario restando los minutos ya trabajados.`)) return
    try {
      const r = await reanudarOrden(o.id)
      if (r.ok) {
        if (r.restanteCero) {
          toast('No queda tiempo pendiente por programar: marca la orden como Completada.', { duration: 6000 })
        } else if (r.fechaPrometidaAnterior) {
          toast(`Orden reanudada. Nueva entrega: ${r.fechaPrometida} (antes era ${r.fechaPrometidaAnterior})`, { duration: 5000 })
        } else {
          toast.success(`Orden reanudada: entrega ${r.fechaPrometida} con ${r.mecanicoNombre}`)
        }
        fetchOrdenes()
      } else {
        toast.error(r.error || 'No se pudo reanudar')
      }
    } catch (error: any) {
      toast.error('Error al reanudar: ' + error.message)
    }
  }

  async function abrirModalCompletado(orden: OrdenServicio) {
    if (!orden.id) { toast.error('ID de orden no válido'); return }
    if (!orden.mecanico_id) {
      toast.error('Primero asigna un mecánico: usa el botón Editar (lápiz) de esta orden, selecciona el mecánico y guarda. Luego podrás completarla.')
      return
    }
    const { data: detalleData, error } = await supabase.from('detalle_ordenes_servicio').select('*').eq('orden_id', orden.id)
    if (error) { toast.error('Error cargando detalle: ' + error.message); return }
    const todosLosDetalles: DetalleItem[] = (detalleData || []).map((d: any) => ({
      id: d.id, tipo: d.tipo, servicio_id: d.servicio_id, item_inventario_id: d.item_inventario_id,
      nombre: d.descripcion || (d.tipo === 'servicio' ? 'Servicio' : 'Repuesto'), descripcion: d.descripcion || '',
      cantidad: d.cantidad, cantidad_usada: d.cantidad_usada, cantidad_dañada: d.cantidad_dañada,
      precio_unitario: d.precio_unitario, subtotal: d.subtotal, estado_item: d.estado_item, esNuevo: false
    }))
    setDetalleServicios(todosLosDetalles.filter(d => d.tipo === 'servicio'))
    setDetalleRepuestos(todosLosDetalles.filter(d => d.tipo === 'repuesto'))
    const initialData: Record<string, { usada: number, dañada: number }> = {}
    todosLosDetalles.filter(d => d.tipo === 'repuesto').forEach((d) => {
      initialData[d.id] = { usada: d.cantidad_usada ?? d.cantidad, dañada: d.cantidad_dañada ?? 0 }
    })
    setCompletionOrdenId(orden.id); setCompletionData(initialData); setShowCompletionModal(true)
  }

  async function confirmarCompletado() {
    if (completandoOrden) { toast.error('Ya se está procesando esta orden'); return }
    if (!completionOrdenId) { toast.error('ID de orden no válido'); return }
    setCompletandoOrden(true)
    try {
      const { data: ordenActual, error: errorOrdenActual } = await supabase
        .from('ordenes_servicio')
        .select('*')
        .eq('id', completionOrdenId)
        .single()
      if (errorOrdenActual) throw errorOrdenActual
      if (!ordenActual.mecanico_id) {
        toast.error('Esta orden no tiene mecánico asignado. Asignalo antes de completar.')
        setShowCompletionModal(false)
        return
      }
      const { data: detallesBD, error: errorDetalles } = await supabase
        .from('detalle_ordenes_servicio')
        .select('*')
        .eq('orden_id', completionOrdenId)
      if (errorDetalles) throw errorDetalles
      let costoRealCalculado = 0
      let costoManoObra = 0
      let costoRepuestosCliente = 0
      for (const det of (detallesBD || [])) {
        if (det.tipo === 'servicio') {
          const subtotal = det.cantidad * det.precio_unitario
          costoRealCalculado += subtotal
          costoManoObra += subtotal
        } else if (det.tipo === 'repuesto') {
          const ajuste = completionData[det.id] || { usada: det.cantidad, dañada: 0 }
          const subtotal = ajuste.usada * det.precio_unitario
          costoRealCalculado += subtotal
          costoRepuestosCliente += subtotal
        }
      }
      for (const det of (detallesBD || []).filter((d: any) => d.tipo === 'repuesto')) {
        if (!det.item_inventario_id) continue
        const ajuste = completionData[det.id] || { usada: det.cantidad, dañada: 0 }
        const { data: itemActual, error: errorItem } = await supabase
          .from('inventario')
          .select('stock_actual, stock_reservado, "stock_dañado"')
          .eq('id', det.item_inventario_id)
          .single()
        if (errorItem) throw errorItem
        const nuevoStockActual = itemActual.stock_actual - ajuste.usada - ajuste.dañada
        const nuevoStockReservado = Math.max(0, (itemActual.stock_reservado || 0) - det.cantidad)
        const nuevoStockDanado = (itemActual.stock_dañado || 0) + ajuste.dañada
        await supabase.from('inventario').update({
          stock_actual: nuevoStockActual,
          stock_reservado: nuevoStockReservado,
          stock_dañado: nuevoStockDanado,
          estado: nuevoStockActual === 0 ? 'agotado' : 'disponible'
        }).eq('id', det.item_inventario_id)
        if (ajuste.usada > 0) {
          await supabase.from('movimientos_inventario').insert({
            item_inventario_id: det.item_inventario_id,
            tipo_movimiento: 'consumo_orden',
            cantidad: -ajuste.usada,
            stock_anterior: itemActual.stock_actual,
            stock_nuevo: nuevoStockActual,
            motivo: ordenActual.tipo_orden === 'garantia'
              ? `Consumo orden de garantía ${ordenActual.numero_orden}`
              : `Consumo orden interna completada`,
            orden_id: completionOrdenId,
            fecha_movimiento: new Date().toISOString(),
            usuario_responsable: 'sistema'
          })
        }
        if (ajuste.dañada > 0) {
          await supabase.from('inventario_dañado').insert({
            item_inventario_id: det.item_inventario_id,
            cantidad: ajuste.dañada,
            causa: 'daño_instalacion',
            descripcion: ordenActual.tipo_orden === 'garantia'
              ? `Dañado durante orden de garantía ${ordenActual.numero_orden}`
              : `Dañado durante orden interna`,
            orden_id: completionOrdenId,
            valor_perdida: ajuste.dañada * det.precio_unitario
          })
        }
        await supabase.from('detalle_ordenes_servicio').update({
          cantidad_usada: ajuste.usada,
          cantidad_dañada: ajuste.dañada,
          estado_item: 'usado'
        }).eq('id', det.id)
      }
      for (const det of (detallesBD || []).filter((d: any) => d.tipo === 'servicio')) {
        await supabase.from('detalle_ordenes_servicio').update({
          estado_item: 'completado',
          cantidad_usada: det.cantidad
        }).eq('id', det.id)
      }
      const { error: errorOrden } = await supabase
        .from('ordenes_servicio')
        .update({
          estado: 'Completada',
          fecha_entrega_real: hoyLocal(),
          costo_real: costoRealCalculado
        })
        .eq('id', completionOrdenId)
      if (errorOrden) throw errorOrden
      await supabase.from('programacion_ordenes').update({ estado: 'completada' }).eq('orden_id', completionOrdenId)
      // ✅ CIERRE 1: tras completar, el motor recompacta el backlog en la capacidad liberada
      await liberarProgramacion(completionOrdenId, 'Compactación tras completado')
      if (ordenActual.tipo_orden === 'garantia' && ordenActual.reclamacion_garantia_id) {
        const { error: errorReclamacion } = await supabase
          .from('reclamaciones_garantia')
          .update({
            estado: 'resuelta',
            costo_mano_obra_garantia: costoManoObra,
            costo_repuestos_cliente: costoRepuestosCliente,
            fecha_resolucion: new Date().toISOString()
          })
          .eq('id', ordenActual.reclamacion_garantia_id)
        if (errorReclamacion) throw errorReclamacion
        const { data: reclamacion } = await supabase
          .from('reclamaciones_garantia')
          .select('garantia_id')
          .eq('id', ordenActual.reclamacion_garantia_id)
          .single()
        if (reclamacion?.garantia_id) {
          await supabase.from('garantias').update({ estado: 'reclamada' }).eq('id', reclamacion.garantia_id)
          const { data: garantia } = await supabase
            .from('garantias')
            .select('venta_id')
            .eq('id', reclamacion.garantia_id)
            .single()
          if (garantia?.venta_id) {
            const { data: venta } = await supabase
              .from('ventas')
              .select('rentabilidad_neta, costo_total_invertido')
              .eq('id', garantia.venta_id)
              .single()
            if (venta) {
              const nuevaRentabilidad = (venta.rentabilidad_neta || 0) - costoManoObra
              const nuevoCostoInvertido = (venta.costo_total_invertido || 0) + costoManoObra
              await supabase.from('ventas').update({
                rentabilidad_neta: nuevaRentabilidad,
                costo_total_invertido: nuevoCostoInvertido,
                margen_porcentaje: nuevoCostoInvertido > 0
                  ? ((nuevaRentabilidad / nuevoCostoInvertido) * 100)
                  : 0
              }).eq('id', garantia.venta_id)
            }
          }
        }
        toast.success(`Orden de garantía completada. Reclamación ${ordenActual.numero_reclamacion || ''} resuelta.`)
      } else {
        if (ordenActual?.bicicleta_adquirida_id) {
          await supabase.from('bicicletas_adquiridas').update({ estado: 'disponible_venta' }).eq('id', ordenActual.bicicleta_adquirida_id)
          fetchBicicletasUsadas()
        }
        toast.success(`Orden completada. Costo real: ${formatCurrency(costoRealCalculado)}`)
      }
      setShowCompletionModal(false)
      setCompletionOrdenId(null)
      setCompletionData({})
      fetchOrdenes()
      fetchInventario()
      fetchOrdenesIndex()
    } catch (error: any) {
      toast.error('Error al completar: ' + error.message)
    } finally {
      setCompletandoOrden(false)
    }
  }

  function resetForm() {
    setFormData({
      numero_orden: '', bicicleta_adquirida_id: '', mecanico_id: '',
      estado: 'Pendiente', diagnostico: '', trabajo_realizado: '',
      costo_estimado: '', costo_real: '', fecha_ingreso: '',
      fecha_entrega_estimada: '', fecha_entrega_real: '', notas: '',
      descripcion_interna: '', es_urgente: false
    })
    setEditingId(null); setShowForm(false)
    setDetalleServicios([]); setDetalleRepuestos([])
    setNuevoServicio({ servicio_id: '', cantidad: '1' }); setNuevoRepuesto({ item_id: '', cantidad: '1' })
    setPromesaPreview(null)
  }

  const getEstadoColor = (estado: string) => {
    switch(estado) {
      case 'Pendiente': return 'bg-yellow-100 text-yellow-800'
      case 'En Proceso': return 'bg-blue-100 text-blue-800'
      case 'Completada': return 'bg-green-100 text-green-800'
      case 'Cancelada': return 'bg-red-100 text-red-800'
      case 'Suspendida': return 'bg-gray-200 text-gray-800'
      default: return 'bg-gray-100 text-gray-800'
    }
  }

  const getTipoOrdenBadge = (tipo: string, prioridad?: number) => {
    if (tipo === 'garantia') {
      return <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-purple-100 text-purple-800 flex items-center gap-1 w-fit"><Shield className="w-3 h-3" /> Garantía</span>
    }
    if (prioridad === 3) {
      return <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-orange-100 text-orange-800 flex items-center gap-1 w-fit"><Flame className="w-3 h-3" /> Interna urgente</span>
    }
    return <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-green-100 text-green-800">Interna</span>
  }

  const formatDate = (d: string) => {
    if (!d) return '-'
    const s = String(d)
    if (s.length <= 10) return `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`
    return new Date(s).toLocaleDateString('es-CO')
  }
  const formatCurrency = (v: number | null | undefined) => {
    if (v === null || v === undefined) return '$0.00'
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v || 0)
  }
  const fmtMin = (m: number) => `${Math.floor(m / 60)}h ${m % 60}m`

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-2xl font-bold text-slate-800">Órdenes de Servicio Internas</h1>
          <p className="text-slate-500 mt-1">Reparación de bicicletas y atención de garantías</p>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={() => { resetForm(); setShowForm(!showForm) }}
            className="bg-green-600 text-white px-4 py-2 rounded-lg flex items-center gap-2 hover:bg-green-700"
          >
            {showForm ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
            {showForm ? 'Cancelar' : 'Nueva Orden Interna'}
          </button>
        </div>
      </div>

      <div className="flex gap-2 flex-wrap">
        <button
          onClick={() => { setFiltroTipo('todas'); setPaginaActual(1) }}
          className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
            filtroTipo === 'todas' ? 'bg-slate-800 text-white' : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
          }`}
        >
          Todas
        </button>
        <button
          onClick={() => { setFiltroTipo('interna'); setPaginaActual(1) }}
          className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors flex items-center gap-2 ${
            filtroTipo === 'interna' ? 'bg-green-600 text-white' : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
          }`}
        >
          <Wrench className="w-4 h-4" /> Internas
        </button>
        <button
          onClick={() => { setFiltroTipo('garantia'); setPaginaActual(1) }}
          className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors flex items-center gap-2 ${
            filtroTipo === 'garantia' ? 'bg-purple-600 text-white' : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
          }`}
        >
          <Shield className="w-4 h-4" /> Garantías
        </button>
        <button
          onClick={() => { setFiltroTipo('pausadas'); setPaginaActual(1) }}
          className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors flex items-center gap-2 ${
            filtroTipo === 'pausadas' ? 'bg-gray-600 text-white' : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
          }`}
        >
          <Pause className="w-4 h-4" /> Pausadas
        </button>
      </div>

      {showForm && (
        <div ref={formRef} className="bg-white p-6 rounded-xl shadow-sm border-2 border-green-300 scroll-mt-20">
          <h2 className="text-lg font-semibold text-slate-800 mb-4">{editingId ? `Editar Orden ${formData.numero_orden}` : 'Nueva Orden Interna'}</h2>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div><label className="block text-sm font-medium text-slate-700 mb-1">Número de Orden</label><input type="text" value={formData.numero_orden} disabled className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-slate-50 text-slate-500" /><p className="text-xs text-green-600 mt-1">Se genera automáticamente</p></div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Bicicleta Adquirida — opcional</label>
                <select value={formData.bicicleta_adquirida_id} onChange={(e) => setFormData({...formData, bicicleta_adquirida_id: e.target.value})} className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-green-500 outline-none">
                  <option value="">Sin bicicleta asociada (ej. rueda, cuadro, accesorio)</option>
                  {bicicletasUsadas.map(b => <option key={b.id} value={b.id}>{b.codigo_inventario} - {b.marca} {b.modelo}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Mecánico {formData.estado === 'Completada' && <span className="text-red-500">*</span>}</label>
                <select value={formData.mecanico_id} onChange={(e) => setFormData({...formData, mecanico_id: e.target.value})} className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-green-500 outline-none">
                  <option value="">Sin asignar (lo define el planificador)</option>
                  {mecanicos.map(m => <option key={m.id} value={m.id}>{m.nombres} {m.apellidos}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Estado</label>
                <select value={formData.estado} onChange={(e) => setFormData({...formData, estado: e.target.value})} className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-green-500 outline-none">
                  <option value="Pendiente">Pendiente</option>
                  <option value="En Proceso">En Proceso</option>
                  <option value="Completada">Completada</option>
                  <option value="Cancelada">Cancelada</option>
                </select>
              </div>
              <div className="flex items-end pb-2">
                <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formData.es_urgente}
                    onChange={(e) => setFormData({ ...formData, es_urgente: e.target.checked })}
                    className="w-4 h-4 accent-orange-600"
                  />
                  <Flame className="w-4 h-4 text-orange-600" />
                  <span className="font-medium">Orden urgente</span>
                </label>
                <p className="text-xs text-slate-500 ml-2">(prioridad 3 — se ubica antes que las internas normales)</p>
              </div>
              <div><label className="block text-sm font-medium text-slate-700 mb-1">Fecha Ingreso *</label><input type="date" value={formData.fecha_ingreso} onChange={(e) => setFormData({...formData, fecha_ingreso: e.target.value})} className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-green-500 outline-none" required /></div>
              <div className="md:col-span-3">
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Objeto / descripción del trabajo {!formData.bicicleta_adquirida_id && <span className="text-red-500">*</span>}
                </label>
                <textarea
                  value={formData.descripcion_interna}
                  onChange={(e) => setFormData({...formData, descripcion_interna: e.target.value})}
                  rows={2}
                  placeholder='Ej.: Rueda delantera 26" - centrado y cambio de rayos; cuadro talla M para pintura...'
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-green-500 outline-none"
                />
                <p className="text-xs text-slate-500 mt-1">Obligatorio si la orden no está asociada a una bicicleta del inventario.</p>
              </div>
            </div>
            <div className="border-t border-slate-200 pt-4">
              <h3 className="text-sm font-semibold text-slate-700 mb-3">Detalles Técnicos</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div><label className="block text-sm font-medium text-slate-700 mb-1">Diagnóstico</label><textarea value={formData.diagnostico} onChange={(e) => setFormData({...formData, diagnostico: e.target.value})} rows={2} className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-green-500 outline-none" /></div>
                <div><label className="block text-sm font-medium text-slate-700 mb-1">Trabajo Realizado</label><textarea value={formData.trabajo_realizado} onChange={(e) => setFormData({...formData, trabajo_realizado: e.target.value})} rows={2} className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-green-500 outline-none" /></div>
              </div>
            </div>
            <div className="border-t border-slate-200 pt-4">
              <h3 className="text-sm font-semibold text-slate-700 mb-3 flex items-center gap-2"><Wrench className="w-4 h-4" /> Servicios Técnicos <span className="text-xs bg-green-100 text-green-800 px-2 py-0.5 rounded">A COSTO</span></h3>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-3">
                <div><label className="block text-xs font-medium text-slate-600 mb-1">Servicio</label><select value={nuevoServicio.servicio_id} onChange={(e) => setNuevoServicio({...nuevoServicio, servicio_id: e.target.value})} className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-green-500 outline-none text-sm"><option value="">Seleccionar...</option>{servicios.map(s => <option key={s.id} value={s.id}>{s.nombre} - {formatCurrency(s.costo_mano_obra)}</option>)}</select></div>
                <div><label className="block text-xs font-medium text-slate-600 mb-1">Cantidad</label><input type="number" min="1" value={nuevoServicio.cantidad} onChange={(e) => setNuevoServicio({...nuevoServicio, cantidad: e.target.value})} className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-green-500 outline-none text-sm" /></div>
                <div className="flex items-end"><button type="button" onClick={agregarServicio} className="w-full px-4 py-2 bg-slate-600 text-white rounded-lg hover:bg-slate-700 flex items-center justify-center gap-2 text-sm"><Plus className="w-4 h-4" /> Agregar</button></div>
              </div>
              {detalleServicios.length > 0 && (
                <div className="bg-green-50 rounded-lg p-3">
                  <table className="w-full text-sm">
                    <thead><tr className="border-b border-green-200"><th className="text-left py-2 text-slate-700">Servicio</th><th className="text-right py-2 text-slate-700">Cant.</th><th className="text-right py-2 text-slate-700">P. Unit.</th><th className="text-right py-2 text-slate-700">Subtotal</th><th className="text-right py-2"></th></tr></thead>
                    <tbody>{detalleServicios.map((item) => (<tr key={item.id} className="border-b border-green-100 last:border-0"><td className="py-2 text-slate-800">{item.nombre}</td><td className="text-right py-2 text-slate-600">{item.cantidad}</td><td className="text-right py-2 text-slate-600">{formatCurrency(item.precio_unitario)}</td><td className="text-right py-2 font-medium text-slate-800">{formatCurrency(item.subtotal)}</td><td className="text-right py-2"><button type="button" onClick={() => eliminarServicio(item.id)} className="text-red-600 hover:text-red-800"><X className="w-4 h-4" /></button></td></tr>))}</tbody>
                    <tfoot><tr className="font-semibold text-slate-800 border-t border-green-300"><td colSpan={3} className="text-right py-2">Total Servicios:</td><td className="text-right py-2">{formatCurrency(totalServicios)}</td><td></td></tr></tfoot>
                  </table>
                </div>
              )}
              {(calculandoPromesa || promesaPreview) && (
                <div className={`mt-3 rounded-lg p-3 text-sm ${promesaPreview?.ok ? 'bg-green-50 border border-green-200' : 'bg-amber-50 border border-amber-200'}`}>
                  {calculandoPromesa ? (
                    <span className="text-slate-600">Calculando promesa de entrega…</span>
                  ) : promesaPreview?.ok ? (
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-green-800">
                      <span className="font-semibold flex items-center gap-1"><Clock className="w-4 h-4" /> Promesa de entrega: {formatDate(promesaPreview.fechaPrometida!)}</span>
                      <span>Mecánico sugerido: {promesaPreview.mecanicoNombre}</span>
                      <span>Duración: {fmtMin(promesaPreview.minutosTotales || 0)}</span>
                      <span className="text-xs text-green-700">{formData.es_urgente ? '(urgente: aprovecha huecos libres)' : '(normal: horas valle)'}</span>
                    </div>
                  ) : (
                    <span className="text-amber-800 flex items-center gap-1"><AlertTriangle className="w-4 h-4" /> {promesaPreview?.error}</span>
                  )}
                </div>
              )}
            </div>
            <div className="border-t border-slate-200 pt-4">
              <h3 className="text-sm font-semibold text-slate-700 mb-3 flex items-center gap-2"><Package className="w-4 h-4" /> Repuestos y Materiales <span className="text-xs bg-green-100 text-green-800 px-2 py-0.5 rounded">A COSTO</span></h3>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-3">
                <div><label className="block text-xs font-medium text-slate-600 mb-1">Repuesto/Material</label><select value={nuevoRepuesto.item_id} onChange={(e) => setNuevoRepuesto({...nuevoRepuesto, item_id: e.target.value})} className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-green-500 outline-none text-sm"><option value="">Seleccionar...</option>{inventario.map(i => <option key={i.id} value={i.id}>{i.nombre} (Disp: {i.stock_actual - (i.stock_reservado || 0)}) - {formatCurrency(i.precio_compra)}</option>)}</select></div>
                <div><label className="block text-xs font-medium text-slate-600 mb-1">Cantidad</label><input type="number" min="1" value={nuevoRepuesto.cantidad} onChange={(e) => setNuevoRepuesto({...nuevoRepuesto, cantidad: e.target.value})} className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-green-500 outline-none text-sm" /></div>
                <div className="flex items-end"><button type="button" onClick={agregarRepuesto} className="w-full px-4 py-2 bg-slate-600 text-white rounded-lg hover:bg-slate-700 flex items-center justify-center gap-2 text-sm"><Plus className="w-4 h-4" /> Agregar</button></div>
              </div>
              {detalleRepuestos.length > 0 && (
                <div className="bg-blue-50 rounded-lg p-3">
                  <table className="w-full text-sm">
                    <thead><tr className="border-b border-blue-200"><th className="text-left py-2 text-slate-700">Repuesto/Material</th><th className="text-right py-2 text-slate-700">Cant.</th><th className="text-right py-2 text-slate-700">P. Unit.</th><th className="text-right py-2 text-slate-700">Subtotal</th><th className="text-right py-2"></th></tr></thead>
                    <tbody>{detalleRepuestos.map((item) => (<tr key={item.id} className="border-b border-blue-100 last:border-0"><td className="py-2 text-slate-800">{item.nombre}</td><td className="text-right py-2 text-slate-600">{item.cantidad}</td><td className="text-right py-2 text-slate-600">{formatCurrency(item.precio_unitario)}</td><td className="text-right py-2 font-medium text-slate-800">{formatCurrency(item.subtotal)}</td><td className="text-right py-2"><button type="button" onClick={() => eliminarRepuesto(item.id)} className="text-red-600 hover:text-red-800"><X className="w-4 h-4" /></button></td></tr>))}</tbody>
                    <tfoot><tr className="font-semibold text-slate-800 border-t border-blue-300"><td colSpan={3} className="text-right py-2">Total Repuestos:</td><td className="text-right py-2">{formatCurrency(totalRepuestos)}</td><td></td></tr></tfoot>
                  </table>
                </div>
              )}
            </div>
            <div className="border-t-2 border-slate-300 pt-4 bg-slate-50 rounded-lg p-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
                <div className="text-right"><span className="text-slate-600">Total Servicios:</span><span className="ml-2 font-medium">{formatCurrency(totalServicios)}</span></div>
                <div className="text-right"><span className="text-slate-600">Total Repuestos:</span><span className="ml-2 font-medium">{formatCurrency(totalRepuestos)}</span></div>
                <div className="text-right border-l border-slate-300 pl-4"><span className="text-slate-800 font-semibold">COSTO TOTAL:</span><span className="ml-2 text-lg font-bold text-green-600">{formatCurrency(granTotal)}</span></div>
              </div>
            </div>
            <div className="flex gap-2 justify-end">
              <button type="button" onClick={resetForm} className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-lg">Cancelar</button>
              <button type="submit" className="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 flex items-center gap-2"><Save className="w-4 h-4" /> {editingId ? 'Actualizar' : 'Guardar'}</button>
            </div>
          </form>
        </div>
      )}

      {/* ✅ Modal de Pausa con guardas: total visible, tope y pendiente en verde */}
      {showPausarModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl max-w-lg w-full">
            <div className="p-6 border-b border-slate-200">
              <h3 className="text-lg font-semibold text-slate-800 flex items-center gap-2">
                <Pause className="w-5 h-5 text-gray-600" />
                Pausar Orden
              </h3>
              <p className="text-sm text-slate-500 mt-1">La orden se congelará y su hueco quedará libre para otras órdenes.</p>
            </div>
            <div className="p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Motivo de la pausa *</label>
                <textarea
                  value={pausarMotivo}
                  onChange={(e) => setPausarMotivo(e.target.value)}
                  rows={3}
                  placeholder="Ej: Esperando repuesto importado, falta especialista, cliente no autorizó presupuesto..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-gray-500 outline-none"
                />
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-3">
                <div className="flex justify-between items-center text-sm">
                  <span className="text-slate-600">Tiempo total de la orden:</span>
                  <span className="font-semibold text-slate-800">{fmtMin(pausarTotalMin)}</span>
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Minutos ya trabajados (avance)</label>
                  <input
                    type="number"
                    min="0"
                    max={pausarTotalMin}
                    value={pausarAvance}
                    onChange={(e) => setPausarAvance(Math.min(parseInt(e.target.value) || 0, pausarTotalMin))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-gray-500 outline-none"
                  />
                  <p className="text-xs text-slate-500 mt-1">Solo lo que el mecánico trabajó de verdad. Orden sin tocar = 0. Máximo: {fmtMin(pausarTotalMin)}.</p>
                </div>
                <div className="flex justify-between items-center text-sm bg-green-50 border border-green-200 rounded-lg px-3 py-2">
                  <span className="text-green-800">Tiempo pendiente que se programará al reanudar:</span>
                  <span className="font-semibold text-green-800">{fmtMin(Math.max(0, pausarTotalMin - pausarAvance))}</span>
                </div>
              </div>
            </div>
            <div className="p-6 border-t border-slate-200 flex justify-end gap-2">
              <button
                onClick={() => { setShowPausarModal(false); setPausarOrdenId(null) }}
                className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                Cancelar
              </button>
              <button
                onClick={confirmarPausa}
                disabled={pausandoOrden}
                className="px-4 py-2 bg-gray-600 text-white rounded-lg hover:bg-gray-700 flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {pausandoOrden ? (
                  <><div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" /> Pausando...</>
                ) : (
                  <><Pause className="w-4 h-4" /> Confirmar Pausa</>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {showCompletionModal && (() => {
        const ordenActual = ordenes.find(o => o.id === completionOrdenId)
        const esGarantia = ordenActual?.tipo_orden === 'garantia'
        return (
          <div className="fixed inset-0 bg-black bg-opacity-50 z-50 flex items-center justify-center p-4">
            <div className="bg-white rounded-xl shadow-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto">
              <div className="p-6 border-b border-slate-200">
                <div className="flex items-center justify-between">
                  <h3 className="text-lg font-semibold text-slate-800 flex items-center gap-2">
                    <CheckCircle className="w-5 h-5 text-green-600" />
                    {esGarantia ? 'Completar Orden de Garantía' : 'Completar Orden y Ajustar Inventario'}
                  </h3>
                  {esGarantia && <Shield className="w-6 h-6 text-purple-600" />}
                </div>
                {esGarantia && (
                  <div className="mt-2 bg-purple-50 border border-purple-200 rounded-lg p-3 text-sm">
                    <p className="text-purple-800 font-medium">⚠️ Orden de Garantía</p>
                    <p className="text-purple-700 text-xs mt-1">
                      Al completar esta orden se cerrará automáticamente la reclamación {ordenActual?.numero_reclamacion || ''}
                      y se recalculará la rentabilidad de la venta original.
                    </p>
                  </div>
                )}
                <p className="text-sm text-slate-500 mt-2">Confirme las cantidades reales usadas y reporte daños si los hubo.</p>
              </div>
              <div className="p-6 space-y-4">
                {detalleRepuestos.length === 0 ? (
                  <p className="text-slate-500 text-center py-4">No hay repuestos en esta orden.</p>
                ) : (
                  <div className="space-y-3">
                    {detalleRepuestos.map((item) => {
                      const data = completionData[item.id] || { usada: item.cantidad, dañada: 0 }
                      return (
                        <div key={item.id} className="bg-slate-50 p-3 rounded-lg border border-slate-200">
                          <div className="font-medium text-slate-800 mb-2">{item.nombre} (Reservado: {item.cantidad})</div>
                          <div className="grid grid-cols-2 gap-4">
                            <div>
                              <label className="block text-xs font-medium text-slate-600 mb-1">Cantidad Usada</label>
                              <input type="number" min="0" max={item.cantidad} value={data.usada} onChange={(e) => setCompletionData({...completionData, [item.id]: {...data, usada: parseInt(e.target.value) || 0}})} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
                            </div>
                            <div>
                              <label className="block text-xs font-medium text-slate-600 mb-1 flex items-center gap-1"><AlertTriangle className="w-3 h-3 text-red-500" /> Cantidad Dañada</label>
                              <input type="number" min="0" max={data.usada} value={data.dañada} onChange={(e) => setCompletionData({...completionData, [item.id]: {...data, dañada: parseInt(e.target.value) || 0}})} className="w-full px-3 py-2 border border-red-300 rounded-lg text-sm" />
                            </div>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
              <div className="p-6 border-t border-slate-200 flex justify-end gap-2">
                <button onClick={() => { setShowCompletionModal(false); setCompletionOrdenId(null); setCompletionData({}) }} className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-lg">Cancelar</button>
                <button onClick={confirmarCompletado} disabled={completandoOrden} className="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed">
                  {completandoOrden ? (
                    <><div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" /> Procesando...</>
                  ) : (
                    <><CheckCircle className="w-4 h-4" /> Confirmar Completado</>
                  )}
                </button>
              </div>
            </div>
          </div>
        )
      })()}

      <div className="relative">
        <Search className="absolute left-3 top-3 w-4 h-4 text-slate-400" />
        <input type="text" placeholder="Buscar por número de orden o estado..." value={searchTerm} onChange={(e) => { setSearchTerm(e.target.value); setPaginaActual(1) }} className="w-full pl-10 pr-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-green-500 outline-none" />
      </div>

      <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
        {loading ? (<div className="p-8 text-center text-slate-500">Cargando...</div>) : ordenes.length === 0 ? (<div className="p-8 text-center text-slate-500">{searchTerm ? 'No se encontraron órdenes' : 'No hay órdenes registradas'}</div>) : (
          <>
            <div className="overflow-x-auto">
              <div className="min-w-[1200px]">
                <table className="w-full">
                  <thead className="bg-slate-50 border-b border-slate-200">
                    <tr>
                      <th className="text-left px-6 py-3 text-sm font-medium text-slate-700">Orden</th>
                      <th className="text-left px-6 py-3 text-sm font-medium text-slate-700">Foto</th>
                      <th className="text-left px-6 py-3 text-sm font-medium text-slate-700">Tipo</th>
                      <th className="text-left px-6 py-3 text-sm font-medium text-slate-700">Bicicleta / Objeto</th>
                      <th className="text-left px-6 py-3 text-sm font-medium text-slate-700">Mecánico</th>
                      <th className="text-left px-6 py-3 text-sm font-medium text-slate-700">Ingreso</th>
                      <th className="text-left px-6 py-3 text-sm font-medium text-slate-700">Estado</th>
                      <th className="text-right px-6 py-3 text-sm font-medium text-slate-700">Costo Real</th>
                      <th className="sticky right-0 bg-slate-50 border-l-2 border-slate-200 px-6 py-3 text-sm font-medium text-slate-700 z-10 shadow-[-4px_0_6px_-1px_rgba(0,0,0,0.05)]">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {ordenes.map((o) => (
                      <tr key={o.id} className="hover:bg-slate-50 group">
                        <td className="px-6 py-4 text-sm font-medium text-slate-900 font-mono">
                          {o.numero_orden}
                          {o.numero_reclamacion && <div className="text-xs text-purple-600 mt-1">Ref: {o.numero_reclamacion}</div>}
                        </td>
                        <td className="px-6 py-4">
                          {o.bicicleta_foto ? (
                            <img
                              src={o.bicicleta_foto}
                              alt="Foto bicicleta"
                              className="h-12 w-12 object-cover rounded-lg border border-slate-200 cursor-pointer hover:scale-110 transition-transform"
                              onClick={(e) => { e.stopPropagation(); window.open(o.bicicleta_foto, '_blank') }}
                            />
                          ) : (
                            <div className="h-12 w-12 bg-slate-100 rounded-lg border border-slate-200 flex items-center justify-center">
                              <Camera className="w-5 h-5 text-slate-400" />
                            </div>
                          )}
                        </td>
                        <td className="px-6 py-4">{getTipoOrdenBadge(o.tipo_orden, o.prioridad)}</td>
                        <td className="px-6 py-4 text-sm text-slate-600">{o.bicicleta_info}</td>
                        <td className="px-6 py-4 text-sm">
                          {!o.mecanico_id && (o.estado === 'Pendiente' || o.estado === 'En Proceso') ? (
                            <span className="text-amber-600 font-medium flex items-center gap-1"><AlertTriangle className="w-3 h-3" /> Sin asignar</span>
                          ) : (
                            <span className="text-slate-600">{o.mecanico_nombre}</span>
                          )}
                        </td>
                        <td className="px-6 py-4 text-sm text-slate-600">{formatDate(o.fecha_ingreso)}</td>
                        <td className="px-6 py-4"><span className={`px-2 py-1 rounded-full text-xs font-medium ${getEstadoColor(o.estado)}`}>{o.estado}</span></td>
                        <td className="px-6 py-4 text-sm text-right font-medium">{formatCurrency(o.costo_real)}</td>
                        <td className="sticky right-0 bg-white group-hover:bg-slate-50 border-l-2 border-slate-200 px-6 py-4 text-right z-10 shadow-[-4px_0_6px_-1px_rgba(0,0,0,0.05)]">
                          <div className="flex justify-end gap-2">
                            {o.estado === 'Completada' ? (
                              <>
                                <button
                                  onClick={() => navigate(`/orden-completada/${o.id}`)}
                                  className="p-2 text-green-600 hover:bg-green-50 rounded"
                                  title="Ver detalle completo"
                                >
                                  <Eye className="w-4 h-4" />
                                </button>
                                <span className="p-2 text-slate-400" title="Orden bloqueada"><Lock className="w-4 h-4" /></span>
                              </>
                            ) : o.estado === 'Suspendida' ? (
                              <>
                                <button onClick={() => setModalDetalle(o)} className="p-2 text-slate-600 hover:bg-slate-100 rounded" title="Ver detalle"><Eye className="w-4 h-4" /></button>
                                <button
                                  onClick={() => handleReanudar(o)}
                                  className="p-2 text-green-600 hover:bg-green-50 rounded"
                                  title="Reanudar orden"
                                >
                                  <Play className="w-4 h-4" />
                                </button>
                                <button onClick={() => handleCancelarOrden(o.id, o.numero_orden)} className="p-2 text-red-600 hover:bg-red-50 rounded" title="Cancelar orden"><Ban className="w-4 h-4" /></button>
                              </>
                            ) : (
                              <>
                                <button onClick={() => setModalDetalle(o)} className="p-2 text-slate-600 hover:bg-slate-100 rounded" title="Ver detalle"><Eye className="w-4 h-4" /></button>
                                {o.tipo_orden !== 'garantia' && (
                                  <button onClick={() => handleEdit(o)} className="p-2 text-blue-600 hover:bg-blue-50 rounded" title="Editar"><Edit className="w-4 h-4" /></button>
                                )}
                                {(o.estado === 'Pendiente' || o.estado === 'En Proceso') && (
                                  <button onClick={() => abrirModalCompletado(o)} className="p-2 text-green-600 hover:bg-green-50 rounded" title={o.mecanico_id ? 'Completar orden' : 'Asigna mecánico para poder completar'}><CheckCircle className="w-4 h-4" /></button>
                                )}
                                {/* ✅ Garantía ya NO bloqueada: se reprograma como orden normal (solo En Proceso truena con toast claro) */}
                                {(o.estado === 'Pendiente' || o.estado === 'En Proceso') && (
                                  <button onClick={() => handleReprogramar(o)} className="p-2 text-purple-600 hover:bg-purple-50 rounded" title="Reprogramar (recalcular mecánico y fecha)"><RefreshCw className="w-4 h-4" /></button>
                                )}
                                {/* ✅ Garantía ya NO bloqueada: se pausa como orden normal */}
                                {(o.estado === 'Pendiente' || o.estado === 'En Proceso') && (
                                  <button
                                    onClick={() => abrirModalPausar(o)}
                                    className="p-2 text-gray-600 hover:bg-gray-50 rounded"
                                    title="Pausar orden"
                                  >
                                    <Pause className="w-4 h-4" />
                                  </button>
                                )}
                                {o.estado !== 'Cancelada' && o.estado !== 'Completada' && o.tipo_orden !== 'garantia' && (
                                  <button onClick={() => handleCancelarOrden(o.id, o.numero_orden)} className="p-2 text-red-600 hover:bg-red-50 rounded" title="Cancelar orden"><Ban className="w-4 h-4" /></button>
                                )}
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <ControlesPaginacion paginaActual={paginaActual} totalRegistros={totalRegistros} registrosPorPagina={registrosPorPagina} onPageChange={setPaginaActual} onRegistrosPorPaginaChange={(cantidad) => { setRegistrosPorPagina(cantidad); setPaginaActual(1) }} />
          </>
        )}
      </div>

      {modalDetalle && (
        <ModalDetalle
          titulo={`Orden ${modalDetalle.numero_orden}`}
          campos={[
            { label: 'Foto Bicicleta', value: modalDetalle.bicicleta_foto, tipo: 'imagen' },
            { label: 'Tipo de Orden', value: modalDetalle.tipo_orden === 'garantia' ? 'Garantía' : (modalDetalle.prioridad === 3 ? 'Interna urgente' : (modalDetalle.bicicleta_adquirida_id ? 'Interna (Reacondicionamiento)' : 'Interna (objeto/trabajo)')), tipo: 'estado' },
            { label: 'Objeto / Trabajo (interna)', value: modalDetalle.descripcion_interna || '-', tipo: 'texto' },
            { label: 'Bicicleta', value: `${modalDetalle.bicicleta_codigo} - ${modalDetalle.bicicleta_info}` },
            { label: 'Mecánico', value: modalDetalle.mecanico_nombre },
            { label: 'Estado', value: modalDetalle.estado, tipo: 'estado' },
            { label: 'Fecha Ingreso', value: modalDetalle.fecha_ingreso, tipo: 'fecha' },
            { label: 'Fecha Entrega Estimada', value: modalDetalle.fecha_entrega_estimada, tipo: 'fecha' },
            { label: 'Fecha Entrega Real', value: modalDetalle.fecha_entrega_real, tipo: 'fecha' },
            { label: 'Costo Estimado', value: modalDetalle.costo_estimado, tipo: 'moneda' },
            { label: 'Costo Real', value: modalDetalle.costo_real, tipo: 'moneda' },
            { label: 'Diagnóstico', value: modalDetalle.diagnostico || '-', tipo: 'texto' },
            { label: 'Trabajo Realizado', value: modalDetalle.trabajo_realizado || '-', tipo: 'texto' },
            { label: 'Notas', value: modalDetalle.notas || '-', tipo: 'texto' },
            ...(modalDetalle.motivo_suspension ? [{ label: 'Motivo de Pausa', value: modalDetalle.motivo_suspension }] : []),
            ...(modalDetalle.numero_reclamacion ? [{ label: 'Reclamación Asociada', value: modalDetalle.numero_reclamacion }] : []),
          ]}
          onClose={() => setModalDetalle(null)}
        />
      )}
    </div>
  )
}