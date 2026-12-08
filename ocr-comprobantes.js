// ocr-comprobantes.js - Motor OCR en navegador con Tesseract.js v5 adaptado a GOXCUP (Firebase v10 Compat)
(function (global) {
  'use strict';

  const TESSERACT_CDN_URL = "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js";

  const MESES_ES = {
    ene: 0, enero: 0,
    feb: 1, febrero: 1,
    mar: 2, marzo: 2,
    abr: 3, abril: 3,
    may: 4, mayo: 4,
    jun: 5, junio: 5,
    jul: 6, julio: 6,
    ago: 7, agosto: 7,
    sep: 8, sept: 8, septiembre: 8, set: 8, setiembre: 8,
    oct: 9, octubre: 9,
    nov: 10, noviembre: 10,
    dic: 11, diciembre: 11
  };

  const pad2 = n => String(n).padStart(2, '0');

  function normalizarTextoSinTildes(str) {
    return String(str ?? '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();
  }

  function fechaHoyLimaISO(ms = Date.now()) {
    const d = new Date(ms);
    try {
      const partes = new Intl.DateTimeFormat('es-PE', {
        timeZone: 'America/Lima',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      }).formatToParts(d);
      let y = '', m = '', day = '';
      partes.forEach(p => {
        if (p.type === 'year') y = p.value;
        if (p.type === 'month') m = p.value;
        if (p.type === 'day') day = p.value;
      });
      if (y && m && day) return `${y}-${m}-${day}`;
    } catch (e) { }
    const utcLima = new Date(ms - 5 * 60 * 60 * 1000);
    return `${utcLima.getUTCFullYear()}-${pad2(utcLima.getUTCMonth() + 1)}-${pad2(utcLima.getUTCDate())}`;
  }

  function esMonedaPeruana(currencyRaw) {
    const c = String(currencyRaw || 'S/').trim();
    if (!c) return true;
    return /^(s\s*\/\s*\.?|pen)$/i.test(c);
  }

  /**
   * Normaliza los métodos de pago configurados en settings/goxcup_config.paymentMethods
   * ([{ bank, number, holder, qrUrl, active }]), priorizando metodoSeleccionadoIdx si el jugador eligió uno.
   */
  function normalizarMetodosPagoVendedor(datosOrganizador = {}, metodoSeleccionadoIdx = null) {
    const rawMethods = Array.isArray(datosOrganizador?.paymentMethods) ? datosOrganizador.paymentMethods : [];
    const billeteras = [];
    const destinatarios = [];

    const registrarBilletera = (bankRaw) => {
      const clean = String(bankRaw || '').trim();
      if (!clean) return;
      const norm = normalizarTextoSinTildes(clean);
      let matched = false;
      if (norm.includes('yape')) { billeteras.push('Yape'); matched = true; }
      if (norm.includes('plin')) { billeteras.push('Plin'); matched = true; }
      if (norm.includes('dale')) { billeteras.push('Dale'); matched = true; }
      if (norm.includes('lemon')) { billeteras.push('Lemon'); matched = true; }
      if (norm.includes('bcp')) { billeteras.push('BCP'); matched = true; }
      if (norm.includes('bbva')) { billeteras.push('BBVA'); matched = true; }
      if (norm.includes('interbank')) { billeteras.push('Interbank'); matched = true; }
      if (norm.includes('scotiabank')) { billeteras.push('Scotiabank'); matched = true; }
      if (norm.includes('bim')) { billeteras.push('BIM'); matched = true; }
      if (norm.includes('tunki')) { billeteras.push('Tunki'); matched = true; }
      if (norm.includes('agora')) { billeteras.push('Agora'); matched = true; }
      if (norm.includes('binance')) { billeteras.push('Binance'); matched = true; }
      if (!matched) {
        billeteras.push(clean);
      }
    };

    const metodosValidos = rawMethods
      .map((m, idx) => ({
        idx,
        bank: String(m?.bank || '').trim(),
        number: String(m?.number || '').trim(),
        holder: String(m?.holder || '').trim(),
        qrUrl: String(m?.qrUrl || '').trim(),
        active: m?.active !== false
      }))
      .filter(m => m.active && (m.bank || m.number || m.holder));

    const idxSel = (metodoSeleccionadoIdx !== null && metodoSeleccionadoIdx !== undefined && metodoSeleccionadoIdx !== '')
      ? Number(metodoSeleccionadoIdx)
      : null;

    const ordenados = [...metodosValidos];
    if (idxSel !== null && Number.isFinite(idxSel)) {
      ordenados.sort((a, b) => (a.idx === idxSel ? -1 : b.idx === idxSel ? 1 : 0));
    }

    ordenados.forEach(m => {
      registrarBilletera(m.bank);
      const telDigitos = m.number.replace(/\D/g, '');
      if (telDigitos.length >= 3 || m.holder) {
        destinatarios.push({
          idx: m.idx,
          bank: m.bank,
          number: telDigitos,
          rawNumber: m.number,
          holder: m.holder,
          esSeleccionado: idxSel !== null && m.idx === idxSel
        });
      }
    });

    return {
      billeteras: [...new Set(billeteras)],
      destinatarios,
      metodos: ordenados,
      metodoSeleccionado: ordenados.find(m => idxSel !== null && m.idx === idxSel) || null
    };
  }

  /**
   * 1. Limpieza anti-trampas:
   * - Corta y descarta todo el texto que aparezca a partir de "Más en Yape".
   * - Ignora cualquier línea que contenga la palabra "Comisión".
   */
  function limpiarTextoAntiTrampas(textoCrudo) {
    let texto = String(textoCrudo || '');
    const matchMasYape = texto.match(/m[aá]s\s+en\s+yape/i);
    if (matchMasYape && typeof matchMasYape.index === 'number') {
      texto = texto.slice(0, matchMasYape.index);
    }

    const lineasFiltradas = texto
      .split(/\r?\n/)
      .filter(linea => !/comisi[oó0]n/i.test(linea));

    return lineasFiltradas.join('\n').trim();
  }

  function parseMontoPeruano(rawNumero) {
    let s = String(rawNumero || '').trim();
    if (!s) return NaN;

    s = s.replace(/\s*([.,])\s*/g, '$1').replace(/[.,]+$/g, '').trim();
    if (!s) return NaN;

    if (/^\d{1,5}\s+\d{2}$/.test(s)) {
      return parseFloat(s.replace(/\s+/, '.'));
    }

    s = s.replace(/\.{2,}/g, '.').replace(/,{2,}/g, ',');

    if (/^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(s)) {
      s = s.replace(/,/g, '');
    } else if (/^\d{1,3}(\.\d{3})+(,\d{1,2})$/.test(s)) {
      s = s.replace(/\./g, '').replace(',', '.');
    } else if (/^\d+,\d{1,2}$/.test(s)) {
      s = s.replace(',', '.');
    } else if (/^\d+\.\d{1,2}$/.test(s)) {
      // Decimal estándar con punto
    } else if (/^[\d.,]+$/.test(s)) {
      const lastDot = s.lastIndexOf('.');
      const lastComma = s.lastIndexOf(',');
      const lastSep = Math.max(lastDot, lastComma);
      if (lastSep !== -1) {
        const decPart = s.slice(lastSep + 1);
        const intPart = s.slice(0, lastSep).replace(/[.,]/g, '');
        if (decPart.length === 1 || decPart.length === 2) {
          s = `${intPart}.${decPart}`;
        } else {
          s = s.replace(/,/g, '');
        }
      }
    } else {
      return NaN;
    }

    const parsed = parseFloat(s);
    return Number.isFinite(parsed) ? parsed : NaN;
  }

  function normalizarOcrCerosMonto(texto) {
    let out = String(texto || '');
    for (let pass = 0; pass < 2; pass++) {
      out = out
        .replace(/(\d)[Oo]/g, '$10')
        .replace(/[Oo](\d)/g, '0$1')
        .replace(/(\d[.,])[Oo]+/g, (m, p1) => p1 + '0'.repeat(m.length - p1.length));
    }
    return out;
  }

  function extraerCandidatoLineaMonto(linea) {
    const mCtx = String(linea || '').match(/^(?:[^\d\n\r]{1,3}|[A-Za-z0-9\/|!]{1,3}\s+)?(\d+(?:[ \t]*[.,][ \t]*\d{3})+(?:[ \t]*[.,][ \t]*\d{1,2})?|\d+[ \t]*[.,][ \t]*\d{1,2}|\d{1,5}[ \t]+\d{2}(?![\d:\/-])|\d+)\s*$/);
    if (!mCtx) return null;
    const valCtx = parseMontoPeruano(mCtx[1]);
    return (Number.isFinite(valCtx) && valCtx > 0 && valCtx < 100000) ? valCtx : null;
  }

  function intentarRescatarDecimalSinPunto(rawToken, valorLeido, esperadoNum) {
    if (esperadoNum === null || !Number.isFinite(esperadoNum)) return null;
    if (Math.abs(esperadoNum - Math.round(esperadoNum)) < 0.001) return null;
    const tokenTrim = String(rawToken || '').trim();
    if (!/^\d{3,6}$/.test(tokenTrim)) return null;
    const esperadoEnCentavos = Math.round(esperadoNum * 100);
    if (valorLeido === esperadoEnCentavos) {
      return Number((valorLeido / 100).toFixed(2));
    }
    return null;
  }

  /**
   * 2. Extracción de Monto
   */
  function extraerMonto(textoLimpio, montoEsperado = null, monedaOrganizador = 'S/') {
    const textoNormMonto = normalizarOcrCerosMonto(textoLimpio)
      .replace(/(\d)[ \t]*\r?\n[ \t]*([.,][ \t]*\d{1,2})/g, '$1$2')
      .replace(/(\d[.,])[ \t]*\r?\n[ \t]*(\d{1,2})(?![\d:])/g, '$1$2');
    const peruano = esMonedaPeruana(monedaOrganizador);
    const numPattern = '(\\d+(?:[ \\t]*[.,][ \\t]*\\d{3})+(?:[ \\t]*[.,][ \\t]*\\d{1,2})?|\\d+[ \\t]*[.,][ \\t]*\\d{1,2}|\\d{1,5}[ \\t]+\\d{2}(?![\\d:\\/-])|\\d+)(?![\\d:])';
    const prefijoPeru = '(?:(?:(?:S|s|5|\\$)\\s*\\/\\s*\\.?|PEN)(?:[ \\t]*\\r?\\n[ \\t]*|[ \\t]*)|(?:S|s|5|\\$)\\s*(?:l|I|1|\\||!)?\\s*\\.?(?:[ \\t]*\\r?\\n[ \\t]*|[ \\t]+))';
    const regexMonto = peruano
      ? new RegExp(`(?:^|[^\\w])${prefijoPeru}${numPattern}`, 'gi')
      : new RegExp(`(?:^|[^\\w])(?:${prefijoPeru}|(?:USD|USDT|COP|MXN|ARS|CLP|EUR|Bs\\.?|RD\\$|US\\$|\\$|€|₡|B\\/\\.)(?:[ \\t]*\\r?\\n[ \\t]*|[ \\t]*))${numPattern}`, 'gi');

    const esperadoNum = montoEsperado !== null && montoEsperado !== undefined && montoEsperado !== ''
      ? Number(montoEsperado)
      : null;

    const candidatos = [];
    const tokensBrutos = [];
    let match;

    while ((match = regexMonto.exec(textoNormMonto)) !== null) {
      const rawMatch = match[1];
      const valor = parseMontoPeruano(rawMatch);
      if (Number.isFinite(valor) && valor > 0 && valor < 1000000) {
        candidatos.push(valor);
        tokensBrutos.push({ raw: rawMatch, val: valor });
      }
    }

    if (candidatos.length === 0) {
      const lineas = textoNormMonto.split(/\r?\n/).map(l => l.trim()).filter(Boolean);

      for (let i = 0; i < lineas.length; i++) {
        if (/(?:¡?\s*yapeaste!?|yapeo\s+exitoso|¡?\s*plineaste!?|enviaste|pago\s+exitoso)/i.test(lineas[i])) {
          for (let j = i + 1; j <= Math.min(i + 3, lineas.length - 1); j++) {
            const val = extraerCandidatoLineaMonto(lineas[j]);
            if (val !== null) {
              candidatos.push(val);
              tokensBrutos.push({ raw: lineas[j], val });
            }
          }
          break;
        }
      }

      if (candidatos.length === 0) {
        const regexFechaLinea = /(?:\d{1,2}\s*(?:de\s+)?(?:ene|feb|mar|abr|may|jun|jul|ago|sep|set|oct|nov|dic)|(?:\d{1,2}[\/\-]){2}20\d{2})/i;
        const regexTitularLinea = /^[A-ZÁÉÍÓÚÑ][a-záéíóúñ*]{1,20}(?:\s+[A-ZÁÉÍÓÚÑa-záéíóúñ*.]{1,20}){1,3}$/;
        const palabrasExcluidas = /\b(yape|yapeaste|plin|plineaste|destino|origen|operacion|celular|comision|enviaste|exitoso|pago)\b/i;

        for (let i = 1; i < lineas.length; i++) {
          const esFecha = regexFechaLinea.test(lineas[i]);
          const esTitular = regexTitularLinea.test(lineas[i]) && !palabrasExcluidas.test(normalizarTextoSinTildes(lineas[i]));
          if (esFecha || esTitular) {
            for (let j = Math.max(0, i - 2); j < i; j++) {
              const val = extraerCandidatoLineaMonto(lineas[j]);
              if (val !== null) {
                candidatos.push(val);
                tokensBrutos.push({ raw: lineas[j], val });
              }
            }
            if (candidatos.length > 0) break;
          }
        }
      }
    }

    for (const item of tokensBrutos) {
      const rescatado = intentarRescatarDecimalSinPunto(item.raw, item.val, esperadoNum);
      if (rescatado !== null && !candidatos.some(c => Math.abs(c - rescatado) < 0.001)) {
        candidatos.push(rescatado);
      }
    }

    let montoLeido = candidatos.length > 0 ? candidatos[0] : null;
    let montoCoincide = false;

    if (esperadoNum !== null && Number.isFinite(esperadoNum)) {
      const coincidencia = candidatos.find(m => Math.abs(m - esperadoNum) < 0.01);
      if (coincidencia !== undefined) {
        montoLeido = coincidencia;
        montoCoincide = true;
      } else if (montoLeido !== null) {
        montoCoincide = Math.abs(montoLeido - esperadoNum) < 0.01;
      }
    }

    return {
      montoLeido,
      candidatos,
      montoCoincide
    };
  }

  /**
   * 3. Extracción de Destino (Yape, Plin, BCP, BBVA, Interbank, etc.)
   */
  function extraerDestino(textoLimpio) {
    const texto = String(textoLimpio || '');
    const entidadesPattern = 'yape|plin|dale|lemon|bcp|bbva|interbank|scotiabank|bim|tunki|agora|binance';
    const regexEntidad = new RegExp(`\\b(${entidadesPattern})\\b`, 'i');

    const normalizarDestino = v => {
      if (!v) return null;
      const norm = normalizarTextoSinTildes(v);
      if (norm.includes('plin')) return 'Plin';
      if (norm.includes('yape')) return 'Yape';
      if (norm.includes('dale')) return 'Dale';
      if (norm.includes('lemon')) return 'Lemon';
      if (norm.includes('bcp')) return 'BCP';
      if (norm.includes('bbva')) return 'BBVA';
      if (norm.includes('interbank')) return 'Interbank';
      if (norm.includes('scotiabank')) return 'Scotiabank';
      if (norm.includes('bim')) return 'BIM';
      if (norm.includes('tunki')) return 'Tunki';
      if (norm.includes('agora')) return 'Agora';
      if (norm.includes('binance')) return 'Binance';
      const clean = String(v).trim();
      return clean ? clean.charAt(0).toUpperCase() + clean.slice(1).toLowerCase() : null;
    };

    const lineas = texto.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    let tuvoCampoDestinoExplicito = false;

    const regexDestinoMismaLinea = new RegExp(`(?:entidad\\s+de\\s+|billetera\\s+de\\s+|cuenta\\s+de\\s+)?destino\\s*[:\\-]?\\s*(?:[^\\n]*?\\b(${entidadesPattern})\\b|\\r?\\n\\s*(${entidadesPattern})\\b)`, 'i');
    const matchDirecto = texto.match(regexDestinoMismaLinea);
    if (matchDirecto) {
      return normalizarDestino(matchDirecto[1] || matchDirecto[2]);
    }

    for (let i = 0; i < lineas.length; i++) {
      if (/(?:entidad\s+de\s+|billetera\s+de\s+)?destino\b/i.test(lineas[i]) && !/origen/i.test(lineas[i])) {
        tuvoCampoDestinoExplicito = true;

        const postLabel = lineas[i].replace(/^.*?(?:entidad\s+de\s+|billetera\s+de\s+|cuenta\s+de\s+)?destino\s*[:\-]?\s*/i, '').trim();
        if (postLabel) {
          const mPost = postLabel.match(regexEntidad);
          if (mPost) return normalizarDestino(mPost[1]);
          if (/^[a-zA-ZáéíóúÁÉÍÓÚñÑ]{2,20}$/.test(postLabel)) {
            return normalizarDestino(postLabel);
          }
        }

        for (let j = i + 1; j < Math.min(i + 4, lineas.length); j++) {
          const m = lineas[j].match(regexEntidad);
          if (m) return normalizarDestino(m[1]);
        }

        if (i + 1 < lineas.length && /^[a-zA-ZáéíóúÁÉÍÓÚñÑ]{2,20}$/.test(lineas[i + 1]) && !/^(celular|numero|nro|monto|fecha|hora|operacion)$/i.test(normalizarTextoSinTildes(lineas[i + 1]))) {
          return normalizarDestino(lineas[i + 1]);
        }
      }
    }

    const regexLineaExactaUpper = new RegExp(`^(${entidadesPattern.toUpperCase()})$`);
    for (let i = 0; i < lineas.length; i++) {
      const l = lineas[i];
      if (regexLineaExactaUpper.test(l)) {
        const anterior = i > 0 ? lineas[i - 1] : '';
        if (!/origen|enviado\s+desde|cuenta\s+de\s+origen/i.test(anterior)) {
          return normalizarDestino(l);
        }
      }
    }

    const regexLineaExacta = new RegExp(`^(${entidadesPattern})$`, 'i');
    for (let i = 0; i < lineas.length; i++) {
      const l = lineas[i];
      if (regexLineaExacta.test(l)) {
        const anterior = i > 0 ? lineas[i - 1] : '';
        if (!/origen|enviado\s+desde|cuenta\s+de\s+origen/i.test(anterior)) {
          return normalizarDestino(l);
        }
      }
    }

    if (!tuvoCampoDestinoExplicito) {
      const tieneYape = /yapeaste|yapeo\s+exitoso|\byape\b/i.test(texto);
      const tienePlin = /\bplineaste\b|\bplin\b/i.test(texto);
      const tieneBinance = /\bbinance\b|\busdt\b/i.test(texto);
      if (tieneYape && !tienePlin) return 'Yape';
      if (tienePlin && !tieneYape) return 'Plin';
      if (tieneBinance && !tieneYape && !tienePlin) return 'Binance';
    }

    return null;
  }

  /**
   * 4. Extracción de Código de Operación (6 a 32 caracteres alfanuméricos)
   */
  function extraerCodigoOperacion(textoLimpio) {
    const texto = String(textoLimpio || '');
    const regexLabel = /(?:n[°ºo.]*\s*(?:de\s*)?|nro\.?\s*(?:de\s*)?|c[oó0]digo\s*(?:de\s*)?)?operaci[oó06e]n/gi;
    let match;

    while ((match = regexLabel.exec(texto)) !== null) {
      const despues = texto.slice(match.index + match[0].length, match.index + match[0].length + 180);
      const lineasPost = despues.split(/\r?\n/);

      const mismaLinea = lineasPost[0] || '';
      const matchMismaLinea = mismaLinea.match(/\b(?=[A-Z0-9]*\d)[A-Z0-9]{6,32}\b/i);
      if (matchMismaLinea) {
        return matchMismaLinea[0].toUpperCase();
      }

      const siguientesNoVacias = lineasPost.slice(1).map(l => l.trim()).filter(Boolean).slice(0, 3);
      if (siguientesNoVacias.length >= 2 && /^\d{10,27}$/.test(siguientesNoVacias[0]) && /^\d{1,18}$/.test(siguientesNoVacias[1])) {
        const combinado = siguientesNoVacias[0] + siguientesNoVacias[1];
        if (combinado.length >= 6 && combinado.length <= 32) {
          return combinado.toUpperCase();
        }
      }

      for (const linea of siguientesNoVacias) {
        const mLinea = linea.match(/\b(?=[A-Z0-9]*\d)[A-Z0-9]{6,32}\b/i);
        if (mLinea) {
          return mLinea[0].toUpperCase();
        }
      }
    }

    return null;
  }

  /**
   * 5. Extracción de Fecha y Hora Peruana (America/Lima)
   */
  function extraerFechaHoraPeruana(textoLimpio) {
    const textoNorm = normalizarTextoSinTildes(textoLimpio);

    const regexMes = /(?:(?:lunes|martes|miercoles|jueves|viernes|sabado|domingo),?\s+)?(\d{1,2})\s*(?:de\s+)?(ene(?:ro)?|feb(?:rero)?|mar(?:zo)?|abr(?:il)?|may(?:o)?|jun(?:io)?|jul(?:io)?|ago(?:sto)?|sep(?:t(?:iembre)?)?|set(?:iembre)?|oct(?:ubre)?|nov(?:iembre)?|dic(?:iembre)?)\.?\s*(?:del?\s+)?(20\d{2})\s*(?:a\s+las\s+|[^\d\n\r]{1,8})(\d{1,2})\s*:\s*(\d{2})(?:\s*:\s*\d{2})?\s*(a\.?\s*m\.?|p\.?\s*m\.?|hs?\.?)?/i;

    const match = textoNorm.match(regexMes);
    let dia, mesIdx, anio, hora, minuto, sufijo, rawMatch;

    if (match) {
      dia = parseInt(match[1], 10);
      const mesToken = match[2].replace(/\./g, '').toLowerCase();
      mesIdx = MESES_ES[mesToken] ?? MESES_ES[mesToken.slice(0, 3)];
      anio = parseInt(match[3], 10);
      hora = parseInt(match[4], 10);
      minuto = parseInt(match[5], 10);
      sufijo = match[6] ? match[6].replace(/\s+/g, '').toLowerCase() : '';
      rawMatch = match[0];
    } else {
      const regexNum = /(\d{1,2})[\/\-](\d{1,2})[\/\-](20\d{2})\s*(?:a\s+las\s+|[^\d\n\r]{1,8})(\d{1,2})\s*:\s*(\d{2})(?:\s*:\s*\d{2})?\s*(a\.?\s*m\.?|p\.?\s*m\.?|hs?\.?)?/i;
      const mNum = textoNorm.match(regexNum);
      if (!mNum) return null;
      dia = parseInt(mNum[1], 10);
      mesIdx = parseInt(mNum[2], 10) - 1;
      anio = parseInt(mNum[3], 10);
      hora = parseInt(mNum[4], 10);
      minuto = parseInt(mNum[5], 10);
      sufijo = mNum[6] ? mNum[6].replace(/\s+/g, '').toLowerCase() : '';
      rawMatch = mNum[0];
    }

    if (!Number.isFinite(dia) || !Number.isFinite(mesIdx) || mesIdx < 0 || mesIdx > 11 || !Number.isFinite(anio)) {
      return null;
    }

    if (sufijo.startsWith('p')) {
      if (hora < 12) hora += 12;
    } else if (sufijo.startsWith('a')) {
      if (hora === 12) hora = 0;
    }

    if (hora < 0 || hora > 23 || minuto < 0 || minuto > 59 || dia < 1 || dia > 31) {
      return null;
    }

    const fechaStr = `${anio}-${pad2(mesIdx + 1)}-${pad2(dia)}`;
    const horaStr = `${pad2(hora)}:${pad2(minuto)}`;
    const timestampLima = new Date(`${fechaStr}T${horaStr}:00-05:00`).getTime();
    if (!Number.isFinite(timestampLima)) return null;

    return {
      fechaStr,
      horaStr,
      timestamp: timestampLima,
      rawMatch
    };
  }

  function formatearFechaBonitaISO(isoStr) {
    const parts = String(isoStr || '').split('-');
    if (parts.length === 3) return `${parts[2]}/${parts[1]}/${parts[0]}`;
    return isoStr;
  }

  function validarFechaHoraPago(fechaHoraParsed, ahoraMs = Date.now()) {
    if (!fechaHoraParsed) {
      return {
        fechaHoraValida: false,
        motivo: 'Fecha y hora: no se pudieron leer en la captura.',
        esDeHoy: false,
        antiguedadMin: null
      };
    }

    const hoyLima = fechaHoyLimaISO(ahoraMs);
    const esDeHoy = fechaHoraParsed.fechaStr === hoyLima;
    if (!esDeHoy) {
      const fechaBonita = formatearFechaBonitaISO(fechaHoraParsed.fechaStr);
      const hoyBonito = formatearFechaBonitaISO(hoyLima);
      return {
        fechaHoraValida: false,
        motivo: `Fecha distinta: la captura es del ${fechaBonita} (hoy es ${hoyBonito}).`,
        esDeHoy: false,
        antiguedadMin: Math.round((ahoraMs - fechaHoraParsed.timestamp) / 60000)
      };
    }

    const diffMin = (ahoraMs - fechaHoraParsed.timestamp) / 60000;
    if (diffMin > 240) {
      return {
        fechaHoraValida: false,
        motivo: `Hora antigua: el pago fue hace ${Math.round(diffMin)} min (máximo 240 min).`,
        esDeHoy: true,
        antiguedadMin: Math.round(diffMin)
      };
    }

    if (diffMin < -5) {
      return {
        fechaHoraValida: false,
        motivo: 'Hora inválida: la hora del comprobante figura en el futuro respecto al reloj actual.',
        esDeHoy: true,
        antiguedadMin: Math.round(diffMin)
      };
    }

    return {
      fechaHoraValida: true,
      motivo: '',
      esDeHoy: true,
      antiguedadMin: Math.round(diffMin)
    };
  }

  /**
   * 6. Doble Candado de Destinatario (Celular y Titular) contra settings/goxcup_config.paymentMethods
   */
  function verificarDestinatario(textoLimpio, datosOrganizador = {}, opts = {}) {
    const infoMetodos = normalizarMetodosPagoVendedor(datosOrganizador, opts.metodoSeleccionadoIdx ?? null);
    const listaDestinatarios = [...infoMetodos.destinatarios];

    if (listaDestinatarios.length === 0) {
      const telLegacy = String(datosOrganizador?.telefonoPago || datosOrganizador?.phone || '').replace(/\D/g, '');
      const titLegacy = String(datosOrganizador?.titularPago || datosOrganizador?.name || '').trim();
      if (telLegacy.length >= 3 || titLegacy) {
        listaDestinatarios.push({ number: telLegacy, holder: titLegacy });
      }
    }

    let textoParaCelular = String(textoLimpio || '');
    if (opts.nroOperacion) {
      textoParaCelular = textoParaCelular.replace(new RegExp(opts.nroOperacion.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), ' ');
    }
    if (opts.fechaRawMatch) {
      const escDate = opts.fechaRawMatch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      textoParaCelular = textoParaCelular.replace(new RegExp(escDate, 'gi'), ' ');
    }
    const lineasCelular = textoParaCelular.split(/\r?\n/).map(l => l.replace(/[\s.*•·°\-_+]+/g, ''));

    const ocrNormClean = normalizarTextoSinTildes(textoLimpio)
      .replace(/[*•·._\-]+/g, ' ')
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const escapeReg = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    let celularCoincide = false;
    let nombreCoincide = false;

    for (const dest of listaDestinatarios) {
      const telefonoPago = String(dest.number || '').replace(/\D/g, '');
      const titularPago = String(dest.holder || '').trim();

      // A) Candado Celular / Cuenta: últimos 3 dígitos
      if (!celularCoincide && telefonoPago.length >= 3) {
        const ultimos3 = telefonoPago.slice(-3);
        if (lineasCelular.some(compacto => compacto.includes(ultimos3))) {
          celularCoincide = true;
        }
      }

      // B) Candado Titular: primer nombre completo + >= 3 primeras letras del apellido
      if (!nombreCoincide && titularPago) {
        const titularNorm = normalizarTextoSinTildes(titularPago).replace(/[^a-z0-9\s]/g, ' ');
        const palabrasTitular = titularNorm.split(/\s+/).filter(Boolean);

        if (palabrasTitular.length >= 1) {
          const primerNombre = palabrasTitular[0];
          const tieneNombre = new RegExp(`(?:^|\\s)${escapeReg(primerNombre)}(?:$|\\s)`).test(ocrNormClean);

          if (tieneNombre) {
            if (palabrasTitular.length === 1) {
              nombreCoincide = true;
            } else {
              const conectores = new Set(['de', 'del', 'la', 'las', 'los', 'y', 'san']);
              const candidatosApellido = palabrasTitular.slice(1).filter(w => !conectores.has(w));
              const listaChequeo = candidatosApellido.length > 0 ? candidatosApellido : palabrasTitular.slice(1);

              nombreCoincide = listaChequeo.some(apellido => {
                const prefijo = apellido.slice(0, Math.min(3, apellido.length));
                return new RegExp(`(?:^|\\s)${escapeReg(prefijo)}[a-z0-9]*`).test(ocrNormClean);
              });
            }
          }
        }
      }

      if (celularCoincide && nombreCoincide) break;
    }

    return {
      celularCoincide,
      nombreCoincide,
      destinatarioCoincide: celularCoincide || nombreCoincide,
      telefonoConfigurado: listaDestinatarios.some(d => (d.number || '').replace(/\D/g, '').length >= 3),
      titularConfigurado: listaDestinatarios.some(d => String(d.holder || '').trim().length > 0)
    };
  }

  function destinoCoincideConBanco(destinoDetectado, bankStr) {
    if (!destinoDetectado || !bankStr) return false;
    const destNorm = normalizarTextoSinTildes(destinoDetectado);
    const bankNorm = normalizarTextoSinTildes(bankStr);
    if (bankNorm === destNorm || bankNorm.includes(destNorm)) return true;
    const tokens = bankNorm.split(/[,/|&\-+\s]+/).filter(Boolean);
    return tokens.some(tok => tok === destNorm || (tok.length >= 3 && destNorm.includes(tok)));
  }

  /**
   * Evalúa las reglas puras del semáforo sobre el texto OCR
   */
  function extraerYValidarTextoOCR(textoCrudo, datosInscripcion = {}, datosOrganizador = {}, ahoraMs = Date.now(), options = {}) {
    const textoLimpio = limpiarTextoAntiTrampas(textoCrudo);
    console.log('[GOXCUP OCR] Texto limpio detectado:', textoLimpio);
    const montoEsperado = datosInscripcion?.montoEsperado ?? datosInscripcion?.entryFee ?? datosInscripcion?.precioTotal ?? datosInscripcion?.precio ?? null;
    const monedaOrganizador = datosOrganizador?.currency || datosInscripcion?.moneda || 'S/';
    const esPeru = esMonedaPeruana(monedaOrganizador);
    const metodoSeleccionadoIdx = options?.metodoSeleccionadoIdx ?? datosInscripcion?.metodoSeleccionadoIdx ?? null;

    const { montoLeido, montoCoincide } = extraerMonto(textoLimpio, montoEsperado, monedaOrganizador);
    const destino = extraerDestino(textoLimpio);
    const nroOperacion = extraerCodigoOperacion(textoLimpio);
    const fechaHoraParsed = extraerFechaHoraPeruana(textoLimpio);
    const valFecha = validarFechaHoraPago(fechaHoraParsed, ahoraMs);
    const valDest = verificarDestinatario(textoLimpio, datosOrganizador, {
      nroOperacion,
      fechaRawMatch: fechaHoraParsed?.rawMatch,
      metodoSeleccionadoIdx
    });

    const infoMetodos = normalizarMetodosPagoVendedor(datosOrganizador, metodoSeleccionadoIdx);
    const metodosPermitidos = infoMetodos.billeteras;
    const metodosLower = metodosPermitidos.map(m => m.toLowerCase());
    const metodoSel = datosInscripcion?.metodoSeleccionado || infoMetodos.metodoSeleccionado || null;

    const destinoPermitido = !destino
      || metodosLower.length === 0
      || infoMetodos.metodos.some(m => destinoCoincideConBanco(destino, m.bank))
      || metodosLower.includes(destino.toLowerCase());

    let destinoCoincideSeleccion = true;
    if (destino && metodoSel && metodoSel.bank) {
      destinoCoincideSeleccion = destinoCoincideConBanco(destino, metodoSel.bank);
    }

    const erroresDetallados = [];
    const faltantes = [];

    // 1. Monto
    if (montoLeido === null) {
      erroresDetallados.push('Monto: no se pudo leer en la captura.');
      faltantes.push('el monto');
    } else if (montoEsperado !== null && !montoCoincide) {
      const monedaLbl = esPeru ? 'S/' : monedaOrganizador;
      erroresDetallados.push(`Monto distinto: se leyó ${monedaLbl} ${montoLeido.toFixed(2)} y la inscripción es ${monedaLbl} ${Number(montoEsperado).toFixed(2)}.`);
      faltantes.push(`el monto esperado (leído ${monedaLbl} ${montoLeido.toFixed(2)}, esperado ${monedaLbl} ${Number(montoEsperado).toFixed(2)})`);
    }

    // 2. Destino
    if (esPeru && destino && metodosLower.length > 0 && !destinoPermitido) {
      erroresDetallados.push(`Destino no aceptado: GOXCUP solo recibe pagos en ${metodosPermitidos.join('/')}, pero la captura indica "${destino}".`);
      faltantes.push('destino incompatible');
    } else if (destino && metodoSel && metodoSel.bank && !destinoCoincideSeleccion) {
      erroresDetallados.push(`Destino distinto: elegiste "${metodoSel.bank}", pero tu captura indica destino "${destino}".`);
      faltantes.push(`destino seleccionado (${metodoSel.bank})`);
    } else if (esPeru && !destino && metodosLower.length > 0) {
      erroresDetallados.push('Destino: no se pudo detectar la billetera o banco destino.');
      faltantes.push('la billetera o banco destino');
    }

    // 3. Fecha y hora
    if (!valFecha.fechaHoraValida) {
      erroresDetallados.push(valFecha.motivo || 'Fecha y hora: no se pudieron validar.');
      faltantes.push(valFecha.motivo || 'la fecha u hora');
    }

    // 4. Titular / Celular
    if ((valDest.telefonoConfigurado || valDest.titularConfigurado) && !valDest.destinatarioCoincide) {
      erroresDetallados.push('Titular/Celular: no coincide con los datos del organizador.');
      faltantes.push('el nombre o celular del titular');
    }

    // 5. N° de operación
    if (!nroOperacion) {
      erroresDetallados.push('N° de operación: no se pudo detectar.');
      faltantes.push('el código de operación');
    }

    if (!esPeru && erroresDetallados.length === 0) {
      erroresDetallados.push(`Moneda extranjera (${monedaOrganizador}): requiere revisión visual del administrador.`);
      faltantes.push(`pago en moneda ${monedaOrganizador}`);
    }

    const motivoAlerta = erroresDetallados.join(' • ');

    // Regla Rojo #2: Destino detectado no existe en ningún método activo de GOXCUP
    if (esPeru && destino && metodosLower.length > 0 && !destinoPermitido) {
      return {
        semaforo: 'ROJO',
        ocrEstado: 'bloqueado',
        codigoBloqueo: 'DESTINO_NO_ACEPTADO',
        mensajeUsuario: `GOXCUP solo recibe pagos a ${metodosPermitidos.join('/')}. Tu captura indica destino: ${destino}.`,
        textoLimpio,
        montoLeido,
        montoEsperado: montoEsperado !== null ? Number(montoEsperado) : null,
        montoCoincide,
        destino,
        destinoPermitido: false,
        destinoCoincideSeleccion: false,
        nroOperacion,
        ...valDest,
        fechaHoraTexto: fechaHoraParsed ? `${fechaHoraParsed.fechaStr} ${fechaHoraParsed.horaStr}` : '',
        fechaHoraValida: valFecha.fechaHoraValida,
        faltantes,
        erroresDetallados,
        motivoAlerta
      };
    }

    const esVerde = esPeru
      && montoCoincide
      && Boolean(destino)
      && destinoPermitido
      && destinoCoincideSeleccion
      && valDest.destinatarioCoincide
      && valFecha.fechaHoraValida
      && Boolean(nroOperacion);

    return {
      semaforo: esVerde ? 'VERDE' : 'AMARILLO',
      ocrEstado: esVerde ? 'verificado' : 'revision_manual',
      codigoBloqueo: null,
      mensajeUsuario: esVerde
        ? 'Comprobante verificado automáticamente. ¡Cupo listo para confirmar!'
        : `${erroresDetallados[0] || 'No pudimos validar todos los datos automáticamente; un Admin revisará tu comprobante.'}`,
      textoLimpio,
      montoLeido,
      montoEsperado: montoEsperado !== null ? Number(montoEsperado) : null,
      montoCoincide,
      destino,
      destinoPermitido: esPeru ? destinoPermitido : true,
      destinoCoincideSeleccion,
      nroOperacion,
      ...valDest,
      fechaHoraTexto: fechaHoraParsed ? `${fechaHoraParsed.fechaStr} ${fechaHoraParsed.horaStr}` : '',
      fechaHoraValida: valFecha.fechaHoraValida,
      faltantes,
      erroresDetallados,
      motivoAlerta
    };
  }

  function verificarOperacionEnLista(codigoDetectado, operacionesUsadas) {
    const codigoNorm = String(codigoDetectado || '').trim().toUpperCase();
    if (!codigoNorm || !operacionesUsadas) return false;
    const iterable = operacionesUsadas instanceof Set
      ? operacionesUsadas
      : (Array.isArray(operacionesUsadas) ? operacionesUsadas : []);
    for (const item of iterable) {
      if (String(item || '').trim().toUpperCase() === codigoNorm) {
        return true;
      }
    }
    return false;
  }

  function sanitizeOperationDocId(nroOperacion) {
    return String(nroOperacion || '').trim().toUpperCase().replace(/\//g, '_');
  }

  /**
   * Consulta directamente en Cloud Firestore (Firebase v10 Compat):
   * 1) used_operations/{nroOperacion}
   * 2) registrations con nroOperacion igual y status != 'rechazado'
   */
  async function verificarOperacionDuplicada(db, codigoDetectado, regIdActual = null) {
    const nroOp = String(codigoDetectado || '').trim().toUpperCase();
    if (!nroOp) return { esDuplicado: false };

    let firestoreDb = db;
    if (!firestoreDb && typeof global.firebase !== 'undefined' && global.firebase.apps && global.firebase.apps.length) {
      try {
        firestoreDb = global.firebase.firestore();
      } catch (e) { }
    }
    if (!firestoreDb) return { esDuplicado: false };

    try {
      const docId = sanitizeOperationDocId(nroOp);
      const usedRef = firestoreDb.collection('used_operations').doc(docId);
      const usedSnap = await usedRef.get();
      if (usedSnap.exists) {
        const usedData = usedSnap.data() || {};
        if (!regIdActual || usedData.registrationId !== regIdActual) {
          return { esDuplicado: true, fuente: 'used_operations' };
        }
      }

      const regSnap = await firestoreDb
        .collection('registrations')
        .where('nroOperacion', '==', nroOp)
        .limit(5)
        .get();

      if (!regSnap.empty) {
        const existeActiva = regSnap.docs.some(doc => {
          if (regIdActual && doc.id === regIdActual) return false;
          const st = doc.data()?.status;
          return st !== 'rechazado';
        });
        if (existeActiva) {
          return { esDuplicado: true, fuente: 'registrations' };
        }
      }

      return { esDuplicado: false };
    } catch (e) {
      console.warn('[GOXCUP OCR] Error consultando operación duplicada en Firestore:', e);
      return { esDuplicado: false };
    }
  }

  async function asegurarTesseract() {
    if (typeof global !== 'undefined' && global.Tesseract) return global.Tesseract;
    if (typeof document === 'undefined') throw new Error('Tesseract requiere un entorno de navegador.');
    await new Promise((resolve, reject) => {
      const existente = document.querySelector('script[src*="tesseract.js"]');
      if (existente) {
        existente.addEventListener('load', resolve, { once: true });
        existente.addEventListener('error', reject, { once: true });
        setTimeout(() => (global.Tesseract ? resolve() : reject(new Error('Timeout cargando Tesseract.js'))), 12000);
        return;
      }
      const s = document.createElement('script');
      s.src = TESSERACT_CDN_URL;
      s.onload = resolve;
      s.onerror = () => reject(new Error('No se pudo cargar Tesseract.js'));
      document.head.appendChild(s);
    });
    return global.Tesseract;
  }

  /**
   * Prepara la imagen para OCR (escala mínima, inversión automática en Dark Mode puro)
   * y genera una miniatura ligera DataURL JPEG (receiptPreviewUrl).
   */
  async function prepararImagenYPreview(archivoImagen) {
    if (typeof document === 'undefined' || !archivoImagen) {
      return { ocrInput: archivoImagen, previewDataUrl: '' };
    }
    return new Promise((resolve) => {
      const img = new Image();
      const isBlob = archivoImagen instanceof Blob;
      const srcUrl = isBlob ? URL.createObjectURL(archivoImagen) : String(archivoImagen);

      img.onload = () => {
        try {
          const w = img.naturalWidth || img.width || 800;
          const h = img.naturalHeight || img.height || 1200;

          const maxPrevW = 720;
          const scalePrev = w > maxPrevW ? maxPrevW / w : 1;
          const cPrev = document.createElement('canvas');
          cPrev.width = Math.round(w * scalePrev);
          cPrev.height = Math.round(h * scalePrev);
          const ctxPrev = cPrev.getContext('2d');
          ctxPrev.drawImage(img, 0, 0, cPrev.width, cPrev.height);
          const previewDataUrl = cPrev.toDataURL('image/jpeg', 0.62);

          const minOcrW = 1000;
          const scaleOcr = w < minOcrW ? minOcrW / w : 1;
          const cOcr = document.createElement('canvas');
          cOcr.width = Math.round(w * scaleOcr);
          cOcr.height = Math.round(h * scaleOcr);
          const ctxOcr = cOcr.getContext('2d');
          ctxOcr.drawImage(img, 0, 0, cOcr.width, cOcr.height);

          const imgData = ctxOcr.getImageData(0, 0, cOcr.width, cOcr.height);
          const px = imgData.data;
          let sumaLum = 0;
          const pasoMuestra = 16;
          let muestras = 0;
          for (let i = 0; i < px.length; i += 4 * pasoMuestra) {
            sumaLum += (0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]);
            muestras++;
          }
          const lumPromedio = muestras > 0 ? sumaLum / muestras : 150;

          if (lumPromedio < 65) {
            for (let i = 0; i < px.length; i += 4) {
              px[i] = 255 - px[i];
              px[i + 1] = 255 - px[i + 1];
              px[i + 2] = 255 - px[i + 2];
            }
            ctxOcr.putImageData(imgData, 0, 0);
          }

          if (isBlob) URL.revokeObjectURL(srcUrl);
          resolve({ ocrInput: cOcr, previewDataUrl });
        } catch (e) {
          if (isBlob) URL.revokeObjectURL(srcUrl);
          resolve({ ocrInput: archivoImagen, previewDataUrl: '' });
        }
      };

      img.onerror = () => {
        if (isBlob) URL.revokeObjectURL(srcUrl);
        resolve({ ocrInput: archivoImagen, previewDataUrl: '' });
      };

      img.src = srcUrl;
    });
  }

  /**
   * Recorta la franja del monto (27%-47% altura, 4%-76% ancho) para el segundo pase ROI
   */
  function recortarZonaMonto(ocrCanvas) {
    if (typeof document === 'undefined' || !ocrCanvas || typeof ocrCanvas.getContext !== 'function') {
      return ocrCanvas;
    }

    const w = ocrCanvas.width || 0;
    const h = ocrCanvas.height || 0;
    if (!w || !h) return ocrCanvas;

    const sx = Math.round(w * 0.04);
    const sy = Math.round(h * 0.27);
    const sw = Math.max(1, Math.round(w * 0.72));
    const sh = Math.max(1, Math.round(h * 0.20));

    const pad = 12;
    const dstW = sw;
    const dstH = sh;

    const cRoi = document.createElement('canvas');
    cRoi.width = dstW + pad * 2;
    cRoi.height = dstH + pad * 2;
    const ctxRoi = cRoi.getContext('2d');
    ctxRoi.fillStyle = '#FFFFFF';
    ctxRoi.fillRect(0, 0, cRoi.width, cRoi.height);
    ctxRoi.imageSmoothingEnabled = true;
    ctxRoi.drawImage(ocrCanvas, sx, sy, sw, sh, pad, pad, dstW, dstH);

    const imgData = ctxRoi.getImageData(0, 0, cRoi.width, cRoi.height);
    const px = imgData.data;
    for (let i = 0; i < px.length; i += 4) {
      const lum = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
      const v = lum < 132 ? 0 : 255;
      px[i] = v;
      px[i + 1] = v;
      px[i + 2] = v;
    }
    ctxRoi.putImageData(imgData, 0, 0);

    return cRoi;
  }

  function seleccionarMontoDesdeTextoRoi(textoZonaMontoRaw, montoEsperadoRoi = null, monedaOrganizadorRoi = 'S/') {
    const textoZonaMonto = String(textoZonaMontoRaw || '')
      .replace(/(\d+)[ \t]*\r?\n[ \t]*([.,])[ \t]*\r?\n[ \t]*(\d{1,2})\b/g, '$1$2$3')
      .replace(/(\d+[.,])[ \t]*\r?\n[ \t]*(\d{1,2})\b/g, '$1$2')
      .replace(/(\d+)[ \t]*\r?\n[ \t]*([.,]\d{1,2})\b/g, '$1$2');

    const resMontoRoi = extraerMonto(textoZonaMonto, montoEsperadoRoi, monedaOrganizadorRoi);
    if (resMontoRoi.montoLeido !== null && Number.isFinite(resMontoRoi.montoLeido) && resMontoRoi.montoCoincide) {
      return resMontoRoi.montoLeido;
    }

    const esperadoNum = (montoEsperadoRoi !== null && montoEsperadoRoi !== undefined && montoEsperadoRoi !== '')
      ? Number(montoEsperadoRoi)
      : null;

    const lineasRoi = normalizarOcrCerosMonto(textoZonaMonto)
      .split(/\r?\n/)
      .map(l => l.trim())
      .filter(Boolean);
    const candidatosLinea = [];

    for (let idx = 0; idx < lineasRoi.length; idx++) {
      const linea = lineasRoi[idx];
      const mLinea = linea.match(/^(?:[S$s5\/|!.\-\s]{0,4})?(\d+(?:\s*[.,]\s*\d{3})*(?:\s*[.,]\s*\d{1,2})?|\d+(?:\s*[.,]\s*\d{1,2})?)\s*[.,]?$/);
      if (!mLinea) continue;
      const rawNum = mLinea[1];
      const val = parseMontoPeruano(rawNum);
      if (Number.isFinite(val) && val > 0 && val < 1000000) {
        const tieneDecimales = /[.,]\s*\d{1,2}$/.test(rawNum);
        const cantDigitos = rawNum.replace(/\D/g, '').length;
        candidatosLinea.push({ val, rawNum, tieneDecimales, cantDigitos });

        const sigLinea = lineasRoi[idx + 1] || '';
        if (!tieneDecimales && /^\d{1,4}$/.test(rawNum.trim()) && /^\d{2}$/.test(sigLinea)) {
          const combinado = parseFloat(`${rawNum.trim()}.${sigLinea}`);
          if (Number.isFinite(combinado) && combinado > 0 && combinado < 100000) {
            candidatosLinea.push({
              val: combinado,
              rawNum: `${rawNum.trim()}.${sigLinea}`,
              tieneDecimales: true,
              cantDigitos: (rawNum.trim() + sigLinea).length
            });
          }
        }
      }
    }

    if (candidatosLinea.length > 0) {
      if (esperadoNum !== null && Number.isFinite(esperadoNum)) {
        for (const c of [...candidatosLinea]) {
          const resc = intentarRescatarDecimalSinPunto(c.rawNum, c.val, esperadoNum);
          if (resc !== null) {
            candidatosLinea.push({ val: resc, rawNum: String(resc), tieneDecimales: true, cantDigitos: String(resc).replace(/\D/g, '').length });
          }
        }
        const exacto = candidatosLinea.find(c => Math.abs(c.val - esperadoNum) < 0.01);
        if (exacto) {
          return exacto.val;
        }
      }

      if (resMontoRoi.montoLeido !== null && Number.isFinite(resMontoRoi.montoLeido)) {
        return resMontoRoi.montoLeido;
      }

      const conDecimales = candidatosLinea.filter(c => c.tieneDecimales);
      const sinRuido1Digito = candidatosLinea.filter(c => c.cantDigitos >= 2 || c.tieneDecimales);
      const pool = conDecimales.length > 0 ? conDecimales : (sinRuido1Digito.length > 0 ? sinRuido1Digito : candidatosLinea);
      return pool[0].val;
    }

    return (resMontoRoi.montoLeido !== null && Number.isFinite(resMontoRoi.montoLeido))
      ? resMontoRoi.montoLeido
      : null;
  }

  function buildOcrDataPayload(evaluacion, ahoraMs) {
    return {
      ocrEstado: evaluacion.ocrEstado,
      semaforo: evaluacion.semaforo,
      codigoBloqueo: evaluacion.codigoBloqueo || null,
      mensajeUsuario: evaluacion.mensajeUsuario || '',
      nroOperacion: evaluacion.nroOperacion || '',
      montoLeido: evaluacion.montoLeido,
      montoEsperado: evaluacion.montoEsperado,
      destino: evaluacion.destino || '',
      destinoCoincideSeleccion: evaluacion.destinoCoincideSeleccion ?? true,
      celularCoincide: Boolean(evaluacion.celularCoincide),
      nombreCoincide: Boolean(evaluacion.nombreCoincide),
      fechaHoraTexto: evaluacion.fechaHoraTexto || '',
      fechaHoraValida: Boolean(evaluacion.fechaHoraValida),
      motivoAlerta: evaluacion.motivoAlerta || '',
      erroresDetallados: evaluacion.erroresDetallados || [],
      faltantes: evaluacion.faltantes || [],
      analizadoEn: ahoraMs
    };
  }

  /**
   * Función principal:
   * Analiza el comprobante de inscripción con Tesseract.js ('spa'), aplica doble pase ROI de monto,
   * valida contra settings/goxcup_config.paymentMethods y consulta used_operations/{nroOperacion} en Firestore.
   */
  async function analizarComprobantePago(archivoImagen, datosInscripcion = {}, datosOrganizador = {}, options = {}) {
    const onProgress = options?.onProgress || datosInscripcion?.onProgress;
    const regIdActual = options?.regIdActual || datosInscripcion?.id || null;
    const ahoraMs = options?.ahoraMs || Date.now();
    let db = options?.db || null;
    if (!db && typeof global.firebase !== 'undefined' && global.firebase.apps && global.firebase.apps.length) {
      try {
        db = global.firebase.firestore();
      } catch (e) { }
    }

    if (onProgress) onProgress(4);
    const Tesseract = await asegurarTesseract();
    if (onProgress) onProgress(8);
    const { ocrInput, previewDataUrl } = await prepararImagenYPreview(archivoImagen);

    if (onProgress) onProgress(12);
    let textoCrudo = '';
    let evaluacion;

    const worker = await Tesseract.createWorker('spa', 1, {
      logger: m => {
        if (onProgress && m.status === 'recognizing text') {
          onProgress(Math.max(15, Math.min(88, Math.round(15 + (m.progress || 0) * 73))));
        }
      }
    });

    try {
      const resOcr = await worker.recognize(ocrInput);
      textoCrudo = resOcr?.data?.text || '';
      if (onProgress) onProgress(90);

      evaluacion = extraerYValidarTextoOCR(textoCrudo, datosInscripcion, datosOrganizador, ahoraMs, options);

      const montoEsperadoPass2 = datosInscripcion?.montoEsperado ?? datosInscripcion?.entryFee ?? datosInscripcion?.precioTotal ?? datosInscripcion?.precio ?? null;
      const monedaOrganizadorPass2 = datosOrganizador?.currency || datosInscripcion?.moneda || 'S/';
      const primerPaseSinCoincidencia = evaluacion.montoLeido === null
        || (montoEsperadoPass2 !== null && montoEsperadoPass2 !== undefined && montoEsperadoPass2 !== '' && !evaluacion.montoCoincide);

      // Segundo pase OCR en ROI de monto si el primer escaneo no leyó monto o no coincidió con montoEsperado
      if (primerPaseSinCoincidencia) {
        if (onProgress) onProgress(93);
        const canvasZonaMonto = recortarZonaMonto(ocrInput);
        await worker.setParameters({
          tessedit_pageseg_mode: '11',
          tessedit_char_whitelist: '0123456789.,S/ '
        });
        const resRoi = await worker.recognize(canvasZonaMonto);
        const textoZonaMontoRaw = resRoi?.data?.text || '';
        console.log('[GOXCUP OCR] Texto zona monto (ROI):', textoZonaMontoRaw);

        const montoRescatado = seleccionarMontoDesdeTextoRoi(textoZonaMontoRaw, montoEsperadoPass2, monedaOrganizadorPass2);
        const esperadoNumPass2 = (montoEsperadoPass2 !== null && montoEsperadoPass2 !== undefined && montoEsperadoPass2 !== '')
          ? Number(montoEsperadoPass2)
          : null;
        const rescatadoCoincide = montoRescatado !== null
          && esperadoNumPass2 !== null
          && Number.isFinite(esperadoNumPass2)
          && Math.abs(montoRescatado - esperadoNumPass2) < 0.01;

        if (montoRescatado !== null && (evaluacion.montoLeido === null || rescatadoCoincide)) {
          textoCrudo = `S/ ${montoRescatado}\n${textoCrudo}`;
          evaluacion = extraerYValidarTextoOCR(textoCrudo, datosInscripcion, datosOrganizador, ahoraMs, options);
        }
      }
    } finally {
      await worker.terminate();
    }

    if (onProgress) onProgress(96);

    // Regla Rojo #1A: Verificar anti-duplicado en lista local
    if (evaluacion.nroOperacion && evaluacion.semaforo !== 'ROJO' && verificarOperacionEnLista(evaluacion.nroOperacion, options?.operacionesUsadas)) {
      if (onProgress) onProgress(100);
      const erroresDup = ['Comprobante duplicado: este N° de operación ya fue utilizado en otra inscripción de GOXCUP.', ...(evaluacion.erroresDetallados || [])];
      const resBloqueo = {
        ...evaluacion,
        semaforo: 'ROJO',
        ocrEstado: 'bloqueado',
        codigoBloqueo: 'OPERACION_DUPLICADA',
        esDuplicado: true,
        erroresDetallados: erroresDup,
        motivoAlerta: erroresDup.join(' • '),
        mensajeUsuario: `Comprobante rechazado: el N° de operación ${evaluacion.nroOperacion} ya fue registrado en otro torneo o inscripción.`,
        previewDataUrl
      };
      return { ...resBloqueo, ocrData: buildOcrDataPayload(resBloqueo, ahoraMs) };
    }

    // Regla Rojo #1B: Verificar anti-duplicado directamente en Cloud Firestore (used_operations/{nroOperacion})
    if (evaluacion.nroOperacion && evaluacion.semaforo !== 'ROJO' && !options?.soloValidacionLocal) {
      const dup = await verificarOperacionDuplicada(db, evaluacion.nroOperacion, regIdActual);
      if (dup.esDuplicado) {
        if (onProgress) onProgress(100);
        const erroresDup = ['Comprobante duplicado: este N° de operación ya fue utilizado en otra inscripción de GOXCUP.', ...(evaluacion.erroresDetallados || [])];
        const resBloqueo = {
          ...evaluacion,
          semaforo: 'ROJO',
          ocrEstado: 'bloqueado',
          codigoBloqueo: 'OPERACION_DUPLICADA',
          esDuplicado: true,
          erroresDetallados: erroresDup,
          motivoAlerta: erroresDup.join(' • '),
          mensajeUsuario: `Comprobante rechazado: el N° de operación ${evaluacion.nroOperacion} ya fue utilizado anteriormente en GOXCUP.`,
          previewDataUrl
        };
        return { ...resBloqueo, ocrData: buildOcrDataPayload(resBloqueo, ahoraMs) };
      }
    }

    if (onProgress) onProgress(100);

    return {
      ...evaluacion,
      esDuplicado: false,
      previewDataUrl,
      ocrData: buildOcrDataPayload(evaluacion, ahoraMs)
    };
  }

  const GoxOcr = {
    normalizarTextoSinTildes,
    fechaHoyLimaISO,
    normalizarMetodosPagoVendedor,
    limpiarTextoAntiTrampas,
    extraerMonto,
    extraerDestino,
    extraerCodigoOperacion,
    extraerFechaHoraPeruana,
    validarFechaHoraPago,
    verificarDestinatario,
    extraerYValidarTextoOCR,
    verificarOperacionEnLista,
    sanitizeOperationDocId,
    verificarOperacionDuplicada,
    asegurarTesseract,
    prepararImagenYPreview,
    recortarZonaMonto,
    seleccionarMontoDesdeTextoRoi,
    analizarComprobantePago
  };

  global.GoxOcr = GoxOcr;
  global.analizarComprobantePago = analizarComprobantePago;
})(typeof window !== 'undefined' ? window : globalThis);
