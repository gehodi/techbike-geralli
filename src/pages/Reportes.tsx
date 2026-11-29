import { useState, useEffect } from 'react'
import { supabase } from '../lib/supabase'
import { FileText, ClipboardList, TrendingUp, Package, Wrench, DollarSign, Download, X } from 'lucide-react'
import toast from 'react-hot-toast'
import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import {
  generarCotizacionPDF,
  generarComparacionPDF,
  generarInventarioPDF
} from '../utils/pdfGenerator'

interface ReporteCard {
  id: number
  titulo: string
  descripcion: string
  icono: React.ReactNode
  color: string
}

interface GrupoOrden {
  key: string
  titulo: string
  color: [number, number, number]
  items: any[]
}

export default function Reportes() {
  const [modalAbierto, setModalAbierto] = useState<number | null>(null)
  const [loading, setLoading] = useState(false)
  const [fechaInicio, setFechaInicio] = useState('')
  const [fechaFin, setFechaFin] = useState('')
  const [mecanicoId, setMecanicoId] = useState('')
  const [estadoOrden, setEstadoOrden] = useState('')
  const [cotizacionId, setCotizacionId] = useState('')
  const [ordenId, setOrdenId] = useState('')
  const [cotizacionesDisponibles, setCotizacionesDisponibles] = useState<any[]>([])
  const [ordenesCompletadas, setOrdenesCompletadas] = useState<any[]>([])
  const [mecanicos, setMecanicos] = useState<any[]>([])

  useEffect(() => {
    if (modalAbierto !== null) {
      if (modalAbierto === 1) fetchCotizacionesPendientes()
      if (modalAbierto === 3) fetchOrdenesCompletadas()
      if (modalAbierto === 5) fetchMecanicos()
    }
  }, [modalAbierto])

  async function fetchCotizacionesPendientes() {
    const { data } = await supabase
      .from('cotizaciones')
      .select(`id, fecha_cotizacion, total, solicitudes_servicio ( clientes (nombres, apellidos), bicicletas (marca, modelo) )`)
      .eq('estado', 'Pendiente')
      .order('id', { ascending: false })
    const procesadas = (data || []).map((c: any) => ({
      id: c.id,
      label: `#${c.id} - ${c.solicitudes_servicio?.clientes?.nombres || ''} ${c.solicitudes_servicio?.clientes?.apellidos || ''} - ${c.solicitudes_servicio?.bicicletas?.marca || ''} ${c.solicitudes_servicio?.bicicletas?.modelo || ''}`,
      cliente: `${c.solicitudes_servicio?.clientes?.nombres || ''} ${c.solicitudes_servicio?.clientes?.apellidos || ''}`,
      bicicleta: `${c.solicitudes_servicio?.bicicletas?.marca || ''} ${c.solicitudes_servicio?.bicicletas?.modelo || ''}`
    }))
    setCotizacionesDisponibles(procesadas)
  }

  async function fetchOrdenesCompletadas() {
    const { data } = await supabase
      .from('ordenes_servicio')
      .select(`id, numero_orden, tipo_orden, clientes (nombres, apellidos), bicicletas (marca, modelo), bicicletas_adquiridas (codigo_inventario, marca, modelo)`)
      .eq('estado', 'Completada')
      .order('id', { ascending: false })
    const procesadas = (data || []).map((o: any) => {
      const esInterna = o.tipo_orden === 'interna_bicicleta_usada' || o.tipo_orden === 'garantia'
      const bici = esInterna ? o.bicicletas_adquiridas : o.bicicletas
      const biciLabel = bici
        ? `${bici.codigo_inventario ? bici.codigo_inventario + ' - ' : ''}${bici.marca || ''} ${bici.modelo || ''}`.trim()
        : 'Sin bicicleta'
      const clienteLabel = o.clientes
        ? `${o.clientes.nombres || ''} ${o.clientes.apellidos || ''}`.trim()
        : (esInterna ? 'Interna' : 'Sin cliente')
      return {
        id: o.id,
        label: `${o.numero_orden || 'S/N'} - ${clienteLabel} - ${biciLabel}`,
        tipo_orden: o.tipo_orden
      }
    })
    setOrdenesCompletadas(procesadas)
  }

  async function fetchMecanicos() {
    const { data } = await supabase
      .from('mecanicos')
      .select('id, nombres, apellidos')
      .order('apellidos')
    setMecanicos(data || [])
  }

  const reportes: ReporteCard[] = [
    { id: 1, titulo: 'Cotización al Cliente', descripcion: 'Generar PDF de cotización para enviar al cliente', icono: <FileText className="w-8 h-8" />, color: 'bg-blue-500' },
    { id: 2, titulo: 'Órdenes por Estado', descripcion: 'Listado por estado, agrupado y totalizado por tipo de orden', icono: <ClipboardList className="w-8 h-8" />, color: 'bg-green-500' },
    { id: 3, titulo: 'Detalle de Orden Completada', descripcion: 'Ver detalle completo de una orden de servicio', icono: <TrendingUp className="w-8 h-8" />, color: 'bg-purple-500' },
    { id: 4, titulo: 'Listado de Inventario', descripcion: 'Inventario completo con existencias reales', icono: <Package className="w-8 h-8" />, color: 'bg-orange-500' },
    { id: 5, titulo: 'Órdenes por Mecánico', descripcion: 'Informe encabezado‑detalle con subtotales por grupo', icono: <Wrench className="w-8 h-8" />, color: 'bg-red-500' },
    { id: 6, titulo: 'Ingresos por Órdenes', descripcion: 'Informe de ingresos solo por órdenes de clientes', icono: <DollarSign className="w-8 h-8" />, color: 'bg-emerald-500' }
  ]

  const handleGenerarReporte = async (reporteId: number) => {
    setLoading(true)
    try {
      switch (reporteId) {
        case 1:
          if (!cotizacionId) { toast.error('Seleccione una cotización'); setLoading(false); return }
          await generarCotizacionDesdeBD(parseInt(cotizacionId))
          break
        case 2:
          if (!estadoOrden) { toast.error('Seleccione un estado'); setLoading(false); return }
          await generarOrdenesDesdeBD(estadoOrden)
          break
        case 3:
          if (!ordenId) { toast.error('Seleccione una orden'); setLoading(false); return }
          await generarComparacionDesdeBD(parseInt(ordenId))
          break
        case 4:
          await generarInventarioDesdeBD()
          break
        case 5:
          if (!mecanicoId || !fechaInicio || !fechaFin) { toast.error('Complete todos los campos'); setLoading(false); return }
          await generarOrdenesMecanicoDesdeBD(parseInt(mecanicoId), fechaInicio, fechaFin)
          break
        case 6:
          if (!fechaInicio || !fechaFin) { toast.error('Seleccione el rango de fechas'); setLoading(false); return }
          await generarIngresosDesdeBD(fechaInicio, fechaFin)
          break
      }
      setModalAbierto(null)
      resetFiltros()
    } catch (error: any) {
      console.error('Error generando reporte:', error)
      toast.error('Error al generar el reporte: ' + (error?.message || 'desconocido'))
    } finally {
      setLoading(false)
    }
  }

  const toNum = (v: any): number => {
    if (v === null || v === undefined) return 0
    return parseFloat(String(v)) || 0
  }

  const money = (v: number): string => {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v || 0)
  }

  const pct = (v: number): string => (v > 0 ? `${v}%` : '—')

  const formatDate = (d: string) => d ? new Date(d).toLocaleDateString('es-CO') : '-'
  const piePagina = () => `Generado: ${new Date().toLocaleDateString('es-CO')} - Space Bike - Sistema de Gestión`

  const procesarOrdenParaReporte = (o: any) => {
    const esInterna = o.tipo_orden === 'interna_bicicleta_usada' || o.tipo_orden === 'garantia'
    const bici = esInterna ? o.bicicletas_adquiridas : o.bicicletas
    const cliente = o.clientes
    return {
      ...o,
      costo_estimado: toNum(o.costo_estimado),
      costo_real: toNum(o.costo_real),
      tipo_orden: o.tipo_orden || 'cliente',
      cliente_nombre: cliente ? `${cliente.nombres || ''} ${cliente.apellidos || ''}`.trim() : (esInterna ? 'Interna' : 'Sin cliente'),
      bicicleta_info: bici ? `${bici.codigo_inventario ? bici.codigo_inventario + ' - ' : ''}${bici.marca || ''} ${bici.modelo || ''}`.trim() : 'Sin bicicleta',
      bicicleta_codigo: bici?.codigo_inventario || '',
      mecanico_nombre: o.mecanicos ? `${o.mecanicos.nombres} ${o.mecanicos.apellidos}` : 'Sin asignar'
    }
  }

  // ✅ Totales por orden. Solo aplica a órdenes de CLIENTE (internas/garantía: descuentos a 0).
  const calcServiciosOrden = (o: any) => {
    const esCliente = (o.tipo_orden || 'cliente') === 'cliente'
    let servBruto = 0, servNeto = 0, moBruta = 0, moNeta = 0
    for (const d of (o.detalle_ordenes_servicio || [])) {
      if (d.tipo !== 'servicio') continue
      const cant = toNum(d.cantidad)
      const precioUnit = toNum(d.precio_unitario)
      const sub = toNum(d.subtotal)
      const descCli = esCliente ? toNum(d.descuento_porcentaje) : 0
      const descCos = esCliente ? toNum(d.descuento_costo_porcentaje) : 0
      const precioBruto = descCli > 0 ? precioUnit / (1 - descCli / 100) : precioUnit
      servBruto += cant * precioBruto
      servNeto += sub
      const costoBase = (d.servicios && d.servicios.costo_mano_obra != null)
        ? toNum(d.servicios.costo_mano_obra)
        : precioUnit
      const costoBrutoLinea = esCliente ? costoBase : precioUnit
      moBruta += cant * costoBrutoLinea
      moNeta += cant * costoBrutoLinea * (1 - descCos / 100)
    }
    return { servBruto, servNeto, descCliente: servBruto - servNeto, moBruta, moNeta, descCosto: moBruta - moNeta }
  }

  // ✅ Desglose por línea. La DESCRIPCIÓN real va en columna 1; el número de cantidad en columna 2 (centrada).
  const desgloseServiciosOrden = (o: any) => {
    const esCliente = (o.tipo_orden || 'cliente') === 'cliente'
    const out: any[] = []
    for (const d of (o.detalle_ordenes_servicio || [])) {
      if (d.tipo !== 'servicio') continue
      const cant = toNum(d.cantidad)
      const precioUnit = toNum(d.precio_unitario)
      const descCli = esCliente ? toNum(d.descuento_porcentaje) : 0
      const descCos = esCliente ? toNum(d.descuento_costo_porcentaje) : 0
      const costoBase = (d.servicios && d.servicios.costo_mano_obra != null)
        ? toNum(d.servicios.costo_mano_obra)
        : precioUnit
      const precioBrutoUnit = descCli > 0 ? precioUnit / (1 - descCli / 100) : precioUnit
      const totalCliente = toNum(d.subtotal)
      const totalMOBruto = cant * costoBase
      const totalMONeto = totalMOBruto * (1 - descCos / 100)
      out.push({
        descripcion: (d.descripcion && String(d.descripcion).trim()) || (d.servicios?.nombre) || 'Servicio',
        cant,
        precioBrutoUnit,
        descCli,
        descCliLine: cant * (precioBrutoUnit - precioUnit),
        totalCliente,
        costoBase,
        descCos,
        descCosLine: totalMOBruto - totalMONeto,
        totalMOBruto,
        totalMONeto
      })
    }
    return out
  }

  const valorOrden = (o: any): number => (o.estado === 'Completada' ? o.costo_real : o.costo_estimado)

  const armarGrupos = (ordenes: any[]): GrupoOrden[] => [
    { key: 'cliente', titulo: 'ÓRDENES DE CLIENTE (TALLER)', color: [37, 99, 235] as [number, number, number], items: ordenes.filter(o => o.tipo_orden === 'cliente') },
    { key: 'interna', titulo: 'ÓRDENES INTERNAS (REACONDICIONAMIENTO)', color: [22, 163, 74] as [number, number, number], items: ordenes.filter(o => o.tipo_orden === 'interna_bicicleta_usada') },
    { key: 'garantia', titulo: 'ÓRDENES DE GARANTÍA', color: [147, 51, 234] as [number, number, number], items: ordenes.filter(o => o.tipo_orden === 'garantia') }
  ].filter(g => g.items.length > 0)

  const generarCotizacionDesdeBD = async (id: number) => {
    const { data: cotizacion } = await supabase.from('cotizaciones').select(`*, solicitudes_servicio ( clientes (nombres, apellidos), bicicletas (marca, modelo) )`).eq('id', id).single()
    const { data: detalle } = await supabase.from('detalle_cotizaciones').select('*').eq('cotizacion_id', id)
    if (cotizacion && detalle) {
      const detalleConvertido = (detalle || []).map((d: any) => ({ ...d, cantidad: toNum(d.cantidad), precio_unitario: toNum(d.precio_unitario), subtotal: toNum(d.subtotal) }))
      const cotizacionProcesada = { ...cotizacion, total: toNum(cotizacion.total), cliente_nombre: `${cotizacion.solicitudes_servicio?.clientes?.nombres || ''} ${cotizacion.solicitudes_servicio?.clientes?.apellidos || ''}`, bicicleta_info: `${cotizacion.solicitudes_servicio?.bicicletas?.marca || ''} ${cotizacion.solicitudes_servicio?.bicicletas?.modelo || ''}` }
      generarCotizacionPDF(cotizacionProcesada, detalleConvertido)
      toast.success('Cotización generada correctamente')
    }
  }

  const generarOrdenesDesdeBD = async (estado: string) => {
    const { data: ordenes, error } = await supabase.from('ordenes_servicio').select(`*, clientes (nombres, apellidos), bicicletas (marca, modelo), bicicletas_adquiridas (codigo_inventario, marca, modelo), mecanicos (nombres, apellidos)`).eq('estado', estado)
    if (error) throw error
    if (!ordenes || ordenes.length === 0) { toast.error(`No hay órdenes en estado ${estado}`); return }
    const procesadas = ordenes.map(procesarOrdenParaReporte)
    const grupos = armarGrupos(procesadas)
    const doc = new jsPDF()
    doc.setFontSize(16)
    doc.text('ÓRDENES DE SERVICIO', 14, 16)
    doc.setFontSize(11)
    doc.text(`Estado: ${estado}`, 14, 24)
    doc.setFontSize(9)
    doc.text(piePagina(), 14, 30)
    let y = 38
    let ingresos = 0
    let costoInterno = 0
    let totalOrdenes = 0
    let totalCompletadas = 0
    for (const g of grupos) {
      const completadas = g.items.filter(o => o.estado === 'Completada')
      const valor = g.items.reduce((s, o) => s + valorOrden(o), 0)
      totalOrdenes += g.items.length
      totalCompletadas += completadas.length
      if (g.key === 'cliente') ingresos += valor
      else costoInterno += valor
      doc.setFontSize(12)
      doc.setTextColor(g.color[0], g.color[1], g.color[2])
      doc.text(g.titulo, 14, y)
      doc.setTextColor(0, 0, 0)
      autoTable(doc, {
        startY: y + 3,
        head: [['N° Orden', 'Cliente / Ref.', 'Bicicleta', 'Mecánico', 'Ingreso', 'Costo Estimado', 'Costo Real']],
        body: g.items.map(o => [o.numero_orden || 'S/N', o.cliente_nombre, o.bicicleta_info, o.mecanico_nombre, formatDate(o.fecha_ingreso), money(o.costo_estimado), money(o.costo_real)]),
        foot: [[{ content: `${g.key === 'cliente' ? 'Valor acumulado como INGRESO' : 'Costo interno (NO es ingreso)'} (${g.items.length} órdenes, ${completadas.length} completadas):`, colSpan: 6, styles: { halign: 'right' } }, { content: money(valor), styles: { halign: 'right' } }]],
        styles: { fontSize: 8 },
        headStyles: { fillColor: g.color },
        footStyles: { fillColor: [240, 240, 240], textColor: [0, 0, 0], fontStyle: 'bold' }
      })
      y = (doc as any).lastAutoTable.finalY + 10
    }
    autoTable(doc, {
      startY: y,
      head: [['RESUMEN POR TIPO DE ORDEN', 'Órdenes', 'Completadas', 'Valor']],
      body: grupos.map(g => { const comp = g.items.filter(o => o.estado === 'Completada'); return [g.titulo, String(g.items.length), String(comp.length), money(g.items.reduce((s, o) => s + valorOrden(o), 0))] }),
      foot: [
        [{ content: `TOTAL ÓRDENES: ${totalOrdenes} | COMPLETADAS: ${totalCompletadas}`, colSpan: 4, styles: { halign: 'center' } }],
        [{ content: 'INGRESOS (solo órdenes de cliente):', colSpan: 3, styles: { halign: 'right' } }, { content: money(ingresos), styles: { halign: 'right' } }],
        [{ content: 'COSTO INTERNO (internas + garantía, NO es ingreso):', colSpan: 3, styles: { halign: 'right' } }, { content: money(costoInterno), styles: { halign: 'right' } }]
      ],
      styles: { fontSize: 9 },
      headStyles: { fillColor: [51, 65, 85] },
      footStyles: { fillColor: [240, 240, 240], textColor: [0, 0, 0], fontStyle: 'bold' }
    })
    doc.save(`Ordenes_Estado_${estado.replace(/\s+/g, '_')}.pdf`)
    toast.success('Reporte de órdenes generado (agrupado por tipo)')
  }

  const generarComparacionDesdeBD = async (ordenIdParam: number) => {
    const { data: orden, error: errorOrden } = await supabase.from('ordenes_servicio').select(`*, clientes (nombres, apellidos), bicicletas (marca, modelo), bicicletas_adquiridas (codigo_inventario, marca, modelo), mecanicos (nombres, apellidos)`).eq('id', ordenIdParam).single()
    if (errorOrden) throw errorOrden
    const { data: detalleOrden, error: errorDetalle } = await supabase.from('detalle_ordenes_servicio').select('*').eq('orden_id', ordenIdParam)
    if (errorDetalle) throw errorDetalle
    if (orden) {
      const detalleOrdenConvertido = (detalleOrden || []).map((d: any) => ({ ...d, cantidad: toNum(d.cantidad), cantidad_usada: toNum(d.cantidad_usada), cantidad_dañada: toNum(d.cantidad_dañada), precio_unitario: toNum(d.precio_unitario), subtotal: toNum(d.subtotal) }))
      const ordenProcesada = procesarOrdenParaReporte(orden)
      let cotizacionProcesada: any = null
      let detalleCotizacion: any[] = []
      if (orden.cotizacion_id) {
        const { data: cotizacion } = await supabase.from('cotizaciones').select('*').eq('id', orden.cotizacion_id).single()
        const { data: detalleCot } = await supabase.from('detalle_cotizaciones').select('*').eq('cotizacion_id', orden.cotizacion_id)
        cotizacionProcesada = cotizacion ? { ...cotizacion, total: toNum(cotizacion.total) } : null
        detalleCotizacion = (detalleCot || []).map((d: any) => ({ ...d, cantidad: toNum(d.cantidad), precio_unitario: toNum(d.precio_unitario), subtotal: toNum(d.subtotal) }))
      }
      generarComparacionPDF(ordenProcesada, cotizacionProcesada, detalleOrdenConvertido, detalleCotizacion)
      toast.success('Detalle de orden generado')
    }
  }

  const generarInventarioDesdeBD = async () => {
    const { data: inventario } = await supabase.from('inventario').select(`*, categorias (nombre), marcas_inventario (nombre), proveedores (nombre)`).order('nombre')
    if (inventario) {
      const inventarioProcesado = inventario.map(i => ({ ...i, stock_actual: toNum(i.stock_actual), stock_reservado: toNum(i.stock_reservado), stock_minimo: toNum(i.stock_minimo), precio_compra: toNum(i.precio_compra), precio_venta: toNum(i.precio_venta), categoria: i.categorias?.nombre || '-', marca: i.marcas_inventario?.nombre || '-' }))
      generarInventarioPDF(inventarioProcesado)
      toast.success('Inventario generado')
    }
  }

  const generarOrdenesMecanicoDesdeBD = async (mecanicoIdParam: number, inicio: string, fin: string) => {
    const { data: mecanico } = await supabase.from('mecanicos').select('nombres, apellidos').eq('id', mecanicoIdParam).single()
    const { data: ordenes, error } = await supabase.from('ordenes_servicio').select(`*, clientes (nombres, apellidos), bicicletas (marca, modelo), bicicletas_adquiridas (codigo_inventario, marca, modelo), detalle_ordenes_servicio (tipo, descripcion, cantidad, precio_unitario, subtotal, descuento_porcentaje, descuento_costo_porcentaje, servicios (costo_mano_obra, nombre))`).eq('mecanico_id', mecanicoIdParam).gte('fecha_ingreso', inicio).lte('fecha_ingreso', fin)
    if (error) throw error
    if (!ordenes || !mecanico) { toast.error('No hay datos para el rango seleccionado'); return }
    const ordenesProcesadas = ordenes.map(o => ({ ...procesarOrdenParaReporte(o), ...calcServiciosOrden(o) }))
    const nombreMecanico = `${mecanico.nombres} ${mecanico.apellidos}`
    const grupos = armarGrupos(ordenesProcesadas)
    if (grupos.length === 0) { toast.error('No hay órdenes para este mecánico en el rango'); return }

    const doc = new jsPDF('l', 'mm', 'a4')
    doc.setFontSize(16)
    doc.text('ÓRDENES POR MECÁNICO — INFORME ENCABEZADO / DETALLE', 14, 16)
    doc.setFontSize(11)
    doc.text(`Mecánico: ${nombreMecanico}`, 14, 24)
    doc.text(`Rango de ingreso: ${inicio} al ${fin}`, 14, 30)
    doc.setFontSize(9)
    doc.text(piePagina(), 14, 36)
    doc.setFontSize(7.5)
    doc.setTextColor(120, 120, 120)
    doc.text('Lectura por orden: ENCABEZADO (orden + totales) → una fila por SERVICIO (descripción real) → TOTAL DE LA ORDEN (suma de sus servicios).', 14, 41)
    doc.text('Columnas aditivas: Precio Bruto − Desc.Cli$ = Ingreso Neto ‖ Costo M.O. Bruto − Desc.Cos$ = Costo M.O. Neto.', 14, 45)
    doc.text('NO sume Costo Bruto con Costo Neto: son el antes/después del descuento al costo. Repuestos no pagan M.O. (no aparecen).', 14, 49)
    doc.text('Filas de color = órdenes NO completadas (informativas). SUBTOTAL DE GRUPO y TOTAL GENERAL acumulan SOLO completadas.', 14, 53)
    doc.setTextColor(0, 0, 0)
    let y = 58

    // ✅ 11 columnas (sin Margen). "Cant." centrada: solo lleva el número; el texto va en "Servicio / Detalle".
    const COLS = ['N° Orden', 'Servicio / Detalle', 'Cant.', 'Precio Bruto', 'Desc.Cli %', 'Desc.Cli $', 'Ingreso Neto', 'Costo M.O. Bruto', 'Desc.Cos %', 'Desc.Cos $', 'Costo M.O. Neto']
    const COLW = {
      0: { cellWidth: 20, fontStyle: 'bold' as const },
      1: { cellWidth: 'auto' as const },
      2: { cellWidth: 10, halign: 'center' as const },
      3: { cellWidth: 20, halign: 'right' as const },
      4: { cellWidth: 12, halign: 'center' as const },
      5: { cellWidth: 16, halign: 'right' as const },
      6: { cellWidth: 20, halign: 'right' as const },
      7: { cellWidth: 20, halign: 'right' as const },
      8: { cellWidth: 12, halign: 'center' as const },
      9: { cellWidth: 16, halign: 'right' as const },
      10: { cellWidth: 20, halign: 'right' as const }
    }

    const ceroTot = () => ({ precioBruto: 0, descCli$: 0, ingresoNeto: 0, costoBruto: 0, descCos$: 0, costoNeto: 0 })
    const sumaTot = (acc: any, o: any) => {
      acc.precioBruto += o.servBruto
      acc.descCli$ += o.descCliente
      acc.ingresoNeto += o.servNeto
      acc.costoBruto += o.moBruta
      acc.descCos$ += o.descCosto
      acc.costoNeto += o.moNeta
    }
    // fila de totales: c0,c1,c2 vacías (las pone quien llama), c3..c10 los 6 montos con sus % vacíos
    const filaTot = (t: any) => [money(t.precioBruto), '', money(t.descCli$), money(t.ingresoNeto), money(t.costoBruto), '', money(t.descCos$), money(t.costoNeto)]

    const bloqueOrden = (o: any, colorGrupo: [number, number, number]) => {
      const sv = desgloseServiciosOrden(o)
      const body: any[] = []
      const tipos: ('h' | 'd' | 't')[] = []
      // ENCABEZADO: descriptor en col.1, número de servicios centrado en col.2
      body.push([
        o.numero_orden || 'S/N',
        `Cliente: ${o.cliente_nombre}  |  Bici: ${o.bicicleta_info}  |  Estado: ${o.estado}  |  ${sv.length} servicio(s)`,
        String(sv.length),
        money(o.servBruto), '', money(o.descCliente), money(o.servNeto),
        money(o.moBruta), '', money(o.descCosto), money(o.moNeta)
      ])
      tipos.push('h')
      if (sv.length === 0) {
        body.push(['', '   (sin servicios de mano de obra en esta orden)', '0', money(0), '', money(0), money(0), money(0), '', money(0), money(0)])
        tipos.push('d')
      } else {
        for (const s of sv) {
          body.push([
            '', `   ${s.descripcion}`, String(s.cant),
            money(s.cant * s.precioBrutoUnit), pct(s.descCli), money(s.descCliLine), money(s.totalCliente),
            money(s.totalMOBruto), pct(s.descCos), money(s.descCosLine), money(s.totalMONeto)
          ])
          tipos.push('d')
        }
      }
      const t = sv.reduce((a, s) => ({
        precioBruto: a.precioBruto + s.cant * s.precioBrutoUnit,
        descCli$: a.descCli$ + s.descCliLine,
        ingresoNeto: a.ingresoNeto + s.totalCliente,
        costoBruto: a.costoBruto + s.totalMOBruto,
        descCos$: a.descCos$ + s.descCosLine,
        costoNeto: a.costoNeto + s.totalMONeto
      }), ceroTot())
      body.push([
        'TOTAL', `   Suma de ${sv.length} servicio(s) de ${o.numero_orden || 'S/N'}`, String(sv.reduce((a, s) => a + s.cant, 0)),
        money(t.precioBruto), '', money(t.descCli$), money(t.ingresoNeto),
        money(t.costoBruto), '', money(t.descCos$), money(t.costoNeto)
      ])
      tipos.push('t')
      autoTable(doc, {
        startY: y,
        head: [COLS],
        body,
        styles: { fontSize: 7, cellPadding: 1.6 },
        headStyles: { fillColor: [71, 85, 105], fontSize: 6.5 },
        columnStyles: COLW,
        didParseCell: (data: any) => {
          if (data.section !== 'body') return
          const tt = tipos[data.row.index]
          if (tt === 'h') { data.cell.styles.fillColor = colorGrupo; data.cell.styles.textColor = [255, 255, 255]; data.cell.styles.fontStyle = 'bold' }
          else if (tt === 't') { data.cell.styles.fillColor = [226, 232, 240]; data.cell.styles.fontStyle = 'bold' }
          else { data.cell.styles.fillColor = [255, 255, 255] }
        }
      })
      y = (doc as any).lastAutoTable.finalY + 5
    }

    const totalGeneral = ceroTot()
    let totalOrdenes = 0
    let totalCompletadas = 0
    for (const g of grupos) {
      doc.setFontSize(12)
      doc.setTextColor(g.color[0], g.color[1], g.color[2])
      doc.text(g.titulo, 14, y)
      doc.setTextColor(0, 0, 0)
      y += 4
      const subtotal = ceroTot()
      let compCount = 0
      for (const o of g.items) {
        bloqueOrden(o, g.color)
        totalOrdenes++
        if (o.estado === 'Completada') { totalCompletadas++; compCount++; sumaTot(subtotal, o); sumaTot(totalGeneral, o) }
      }
      // SUBTOTAL DEL GRUPO: número de órdenes completadas centrado en col.2
      autoTable(doc, {
        startY: y,
        body: [[`SUBTOTAL ${g.key.toUpperCase()}`, `Órdenes completadas del grupo: ${compCount}`, String(compCount), ...filaTot(subtotal)]],
        styles: { fontSize: 8, cellPadding: 2, fontStyle: 'bold' },
        columnStyles: COLW,
        didParseCell: (data: any) => {
          if (data.section !== 'body') return
          data.cell.styles.fillColor = [203, 213, 225]
          data.cell.styles.fontStyle = 'bold'
        }
      })
      y = (doc as any).lastAutoTable.finalY + 8
    }
    // TOTAL GENERAL
    autoTable(doc, {
      startY: y,
      body: [['TOTAL GENERAL', `Órdenes completadas (todos los grupos): ${totalCompletadas}`, String(totalCompletadas), ...filaTot(totalGeneral)]],
      styles: { fontSize: 9, cellPadding: 2.5, fontStyle: 'bold' },
      columnStyles: COLW,
      didParseCell: (data: any) => {
        if (data.section !== 'body') return
        data.cell.styles.fillColor = [51, 65, 85]
        data.cell.styles.textColor = [255, 255, 255]
        data.cell.styles.fontStyle = 'bold'
      }
    })
    doc.save(`Ordenes_Mecanico_${nombreMecanico.replace(/\s+/g, '_')}_${inicio}_a_${fin}.pdf`)
    toast.success('Reporte por mecánico generado (cantidades centradas, sin margen)')
  }

  const generarIngresosDesdeBD = async (inicio: string, fin: string) => {
    const { data: ordenes, error } = await supabase.from('ordenes_servicio').select(`*, clientes (nombres, apellidos), bicicletas (marca, modelo), bicicletas_adquiridas (codigo_inventario, marca, modelo), detalle_ordenes_servicio (tipo, subtotal)`).eq('estado', 'Completada').or('tipo_orden.eq.cliente,tipo_orden.is.null').gte('fecha_entrega_real', inicio).lte('fecha_entrega_real', fin)
    if (error) throw error
    if (!ordenes || ordenes.length === 0) { toast.error('No hay órdenes de cliente completadas en el rango'); return }
    const procesadas = ordenes.map(o => {
      const totalServicios = (o.detalle_ordenes_servicio || []).filter((d: any) => d.tipo === 'servicio').reduce((sum: number, d: any) => sum + toNum(d.subtotal), 0)
      const totalRepuestos = (o.detalle_ordenes_servicio || []).filter((d: any) => d.tipo === 'repuesto').reduce((sum: number, d: any) => sum + toNum(d.subtotal), 0)
      return { ...procesarOrdenParaReporte(o), total_servicios: totalServicios, total_repuestos: totalRepuestos }
    })
    const totalServ = procesadas.reduce((s, o) => s + o.total_servicios, 0)
    const totalRep = procesadas.reduce((s, o) => s + o.total_repuestos, 0)
    const granTotal = procesadas.reduce((s, o) => s + o.costo_real, 0)
    const doc = new jsPDF()
    doc.setFontSize(16)
    doc.text('INGRESOS POR ÓRDENES COMPLETADAS', 14, 16)
    doc.setFontSize(11)
    doc.text(`Rango de entrega: ${inicio} al ${fin}`, 14, 24)
    doc.setFontSize(9)
    doc.text('Incluye únicamente órdenes de servicio a clientes (las internas y garantías no generan ingreso).', 14, 30)
    doc.text('Los servicios ya están netos del descuento al cliente congelado en la línea; los repuestos no llevan descuento.', 14, 34)
    doc.text(piePagina(), 14, 40)
    autoTable(doc, {
      startY: 46,
      head: [['N° Orden', 'Cliente', 'Bicicleta', 'Entrega', 'Servicios', 'Repuestos', 'Total']],
      body: procesadas.map(o => [o.numero_orden || 'S/N', o.cliente_nombre, o.bicicleta_info, formatDate(o.fecha_entrega_real), money(o.total_servicios), money(o.total_repuestos), money(o.costo_real)]),
      foot: [[{ content: `Servicios: ${money(totalServ)} | Repuestos: ${money(totalRep)} | TOTAL INGRESOS:`, colSpan: 6, styles: { halign: 'right' } }, { content: money(granTotal), styles: { halign: 'right' } }]],
      styles: { fontSize: 9 },
      headStyles: { fillColor: [5, 150, 105] },
      footStyles: { fillColor: [240, 240, 240], textColor: [0, 0, 0], fontStyle: 'bold' }
    })
    doc.save(`Ingresos_${inicio}_a_${fin}.pdf`)
    toast.success('Informe de ingresos generado (solo clientes)')
  }

  const resetFiltros = () => {
    setFechaInicio('')
    setFechaFin('')
    setMecanicoId('')
    setEstadoOrden('')
    setCotizacionId('')
    setOrdenId('')
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-800">Reportes PDF</h1>
        <p className="text-slate-500 mt-1">Genere informes y documentos PDF del sistema</p>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {reportes.map((reporte) => (
          <div key={reporte.id} className="bg-white rounded-xl shadow-sm border border-slate-200 p-6 hover:shadow-md transition-shadow cursor-pointer" onClick={() => setModalAbierto(reporte.id)}>
            <div className={`${reporte.color} w-16 h-16 rounded-lg flex items-center justify-center text-white mb-4`}>{reporte.icono}</div>
            <h3 className="text-lg font-semibold text-slate-800 mb-2">{reporte.titulo}</h3>
            <p className="text-sm text-slate-500">{reporte.descripcion}</p>
            <div className="mt-4 flex items-center text-blue-600 text-sm font-medium"><Download className="w-4 h-4 mr-2" />Generar Reporte</div>
          </div>
        ))}
      </div>
      {modalAbierto !== null && (
        <div className="fixed inset-0 bg-black bg-opacity-50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl max-w-lg w-full max-h-[90vh] overflow-y-auto">
            <div className="p-6 border-b border-slate-200 flex justify-between items-center">
              <h3 className="text-lg font-semibold text-slate-800">{reportes.find(r => r.id === modalAbierto)?.titulo}</h3>
              <button onClick={() => { setModalAbierto(null); resetFiltros() }} className="text-slate-400 hover:text-slate-600"><X className="w-5 h-5" /></button>
            </div>
            <div className="p-6 space-y-4">
              {modalAbierto === 1 && (
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-2">Cotización Pendiente</label>
                  <select value={cotizacionId} onChange={(e) => setCotizacionId(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none">
                    <option value="">Seleccionar cotización...</option>
                    {cotizacionesDisponibles.map(c => (<option key={c.id} value={c.id}>{c.label}</option>))}
                  </select>
                  {cotizacionesDisponibles.length === 0 && (<p className="text-xs text-slate-500 mt-1">No hay cotizaciones pendientes</p>)}
                </div>
              )}
              {modalAbierto === 2 && (
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-2">Estado de Órdenes</label>
                  <select value={estadoOrden} onChange={(e) => setEstadoOrden(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none">
                    <option value="">Seleccionar estado...</option>
                    <option value="Pendiente">Pendiente</option>
                    <option value="En Proceso">En Proceso</option>
                    <option value="Completada">Completada</option>
                  </select>
                </div>
              )}
              {modalAbierto === 3 && (
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-2">Orden Completada</label>
                  <select value={ordenId} onChange={(e) => setOrdenId(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none">
                    <option value="">Seleccionar orden...</option>
                    {ordenesCompletadas.map(o => (<option key={o.id} value={o.id}>{o.label}</option>))}
                  </select>
                  {ordenesCompletadas.length === 0 && (<p className="text-xs text-slate-500 mt-1">No hay órdenes completadas</p>)}
                </div>
              )}
              {modalAbierto === 5 && (
                <>
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-2">Mecánico</label>
                    <select value={mecanicoId} onChange={(e) => setMecanicoId(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none">
                      <option value="">Seleccionar mecánico...</option>
                      {mecanicos.map(m => (<option key={m.id} value={m.id}>{m.nombres} {m.apellidos}</option>))}
                    </select>
                    {mecanicos.length === 0 && (<p className="text-xs text-slate-500 mt-1">No hay mecánicos registrados</p>)}
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div><label className="block text-sm font-medium text-slate-700 mb-2">Fecha Inicio</label><input type="date" value={fechaInicio} onChange={(e) => setFechaInicio(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none" /></div>
                    <div><label className="block text-sm font-medium text-slate-700 mb-2">Fecha Fin</label><input type="date" value={fechaFin} onChange={(e) => setFechaFin(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none" /></div>
                  </div>
                </>
              )}
              {modalAbierto === 6 && (
                <div className="grid grid-cols-2 gap-4">
                  <div><label className="block text-sm font-medium text-slate-700 mb-2">Fecha Inicio</label><input type="date" value={fechaInicio} onChange={(e) => setFechaInicio(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none" /></div>
                  <div><label className="block text-sm font-medium text-slate-700 mb-2">Fecha Fin</label><input type="date" value={fechaFin} onChange={(e) => setFechaFin(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none" /></div>
                </div>
              )}
            </div>
            <div className="p-6 border-t border-slate-200 flex justify-end gap-2">
              <button onClick={() => { setModalAbierto(null); resetFiltros() }} className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-lg">Cancelar</button>
              <button onClick={() => handleGenerarReporte(modalAbierto)} disabled={loading} className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 flex items-center gap-2 disabled:opacity-50">
                {loading ? (<><div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />Generando...</>) : (<><Download className="w-4 h-4" />Generar PDF</>)}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}