// Codes describe the observed failure, not an inferred cause of a server outage.
export class MultinodeRequestError extends Error {
  constructor(code, message, stage, httpStatus = 0) {
    super(message);
    this.code = code;
    this.stage = stage;
    this.httpStatus = httpStatus;
  }
}

export async function requestJson(fetcher, stage) {
  let response;
  try { response = await fetcher(); }
  catch (error) { throw new MultinodeRequestError('Error 101', error.message || String(error), stage); }
  let data;
  try { data = await response.json(); }
  catch (error) {
    const code = !response.ok ? 'Error 102' : error instanceof SyntaxError ? 'Error 103' : 'Error 101';
    throw new MultinodeRequestError(code, error.message || String(error), stage, response.status);
  }
  if (!response.ok) {
    const pieces = [];
    const message = data?.error?.message || data?.error || data?.message;
    if (message) pieces.push(typeof message === 'string' ? message : JSON.stringify(message));
    for (const [id, node] of Object.entries(data?.node_errors || {})) {
      for (const error of (node.errors || []).slice(0, 2)) {
        pieces.push(`${id}: ${error.message || error.type}${error.details ? ` (${error.details})` : ''}`);
      }
    }
    throw new MultinodeRequestError('Error 102', pieces.join(' · ') || `HTTP ${response.status}`, stage, response.status);
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new MultinodeRequestError('Error 103', 'Expected a JSON object', stage, response.status);
  }
  return data;
}

export async function readComparisonImage(fetcher) {
  let response;
  try {
    response = await fetcher();
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.blob();
  } catch (error) {
    throw new MultinodeRequestError('Error 104', error.message || String(error), 'comparison', response?.status);
  }
}

const messages = {
  'Error 101': [
    ['Could not get a response', 'Не удалось получить ответ'],
    ['Check the ComfyUI console and connection. If ComfyUI is unresponsive, restart it and refresh this page.', 'Проверь консоль ComfyUI и соединение. Если ComfyUI не отвечает — перезапусти его и обнови страницу.'],
  ],
  'Error 102': [
    ['ComfyUI rejected the request', 'ComfyUI отклонил запрос'],
    ['Open Details for the server response. Check the indicated inputs, models or nodes before trying again.', 'Открой подробности с ответом сервера. Перед повтором проверь указанные входные данные, модели или ноды.'],
  ],
  'Error 103': [
    ['Unexpected server response', 'Неожиданный ответ сервера'],
    ['Refresh the page. If this repeats, send the error details and ComfyUI console log to RMS support.', 'Обнови страницу. Если ошибка повторяется — отправь подробности и лог консоли ComfyUI в поддержку RMS.'],
  ],
  'Error 104': [
    ['Could not read the comparison image', 'Не удалось прочитать изображение для сравнения'],
    ['Load the source image again. If it is unavailable in ComfyUI too, check the console and connection.', 'Загрузи исходное изображение повторно. Если оно недоступно и в ComfyUI — проверь консоль и соединение.'],
  ],
  'Error 201': [
    ['Not enough memory', 'Недостаточно памяти'],
    ['Reduce generation resolution or batch size and close other GPU-heavy apps. If ComfyUI is unresponsive, restart it.', 'Уменьши разрешение генерации или размер пакета и закрой другие приложения, нагружающие видеокарту. Если ComfyUI не отвечает — перезапусти его.'],
  ],
  'Error 202': [
    ['Generation failed', 'Ошибка выполнения генерации'],
    ['Open Details for the failing node and original error. If it repeats, send these details and the ComfyUI console log to RMS support.', 'В подробностях — нода и исходная ошибка. Если сбой повторяется — отправь их вместе с логом консоли ComfyUI в поддержку RMS.'],
  ],
  'Error 900': [
    ['Action could not be completed', 'Не удалось выполнить действие'],
    ['', ''],
  ],
};

const stages = {
  workflow: ['Loading workflow', 'Загрузка workflow'],
  source: ['Uploading source image', 'Передача исходного изображения'],
  mask: ['Uploading mask', 'Передача маски'],
  'mask-base': ['Saving editable mask', 'Сохранение редактируемой маски'],
  reference: ['Uploading reference', 'Передача референса'],
  comparison: ['Preparing image comparison', 'Подготовка сравнения изображений'],
  prompt: ['Submitting generation', 'Отправка задания'],
  execution: ['Executing generation', 'Выполнение генерации'],
  operation: ['Preparing / performing action', 'Подготовка / выполнение действия'],
};

export function errorPresentation(error, context = {}, language = 'en') {
  const ru = language === 'ru' ? 1 : 0;
  const raw = String(error?.message || error || 'Unknown error');
  let code = error instanceof MultinodeRequestError ? error.code : context.execution ? 'Error 202' : 'Error 900';
  if (code === 'Error 900' && /(?:^|: )(?:Failed to fetch|NetworkError when attempting to fetch resource\.?|Load failed)$/.test(raw)) code = 'Error 101';
  // A failed fetch alone is not evidence of a memory shortage.
  if (context.execution && /\bout\s+of\s+memory\b|OutOfMemoryError|MemoryError/i.test(`${context.exceptionType || ''} ${raw}`)) code = 'Error 201';
  const stage = error?.stage || (context.execution ? 'execution' : 'operation');
  const [title, advice] = messages[code];
  let hint = code === 'Error 900' ? raw : advice[ru];
  if (stage === 'prompt' && (code === 'Error 101' || code === 'Error 103')) {
    hint = [
      'Check the queue before trying again: the job may already have been accepted. If ComfyUI is unresponsive, restart it and refresh this page.',
      'Перед повтором проверь очередь: задание могло уже поступить. Если ComfyUI не отвечает — перезапусти его и обнови страницу.',
    ][ru];
  }
  const stageLabel = (stages[stage] || stages.operation)[ru];
  const details = [
    code, new Date().toISOString(),
    `Mode: ${context.mode || '-'}`, `Stage: ${stage}`,
    error?.httpStatus ? `HTTP: ${error.httpStatus}` : '',
    context.nodeId != null ? `Node: ${context.nodeId}${context.nodeType ? ` (${context.nodeType})` : ''}` : '',
    context.exceptionType ? `Exception: ${context.exceptionType}` : '',
    raw,
  ].filter(Boolean).join('\n');
  return {code, title: title[ru], hint, stage: stageLabel, details, detailsLabel: ['Details', 'Подробности'][ru]};
}

export function renderErrorNotice(element, error, context, language) {
  const info = errorPresentation(error, context, language);
  const document = element.ownerDocument;
  const title = document.createElement('strong');
  title.textContent = `${info.code} · ${info.title}`;
  const hint = document.createElement('div');
  hint.textContent = info.hint;
  const details = document.createElement('details');
  const summary = document.createElement('summary');
  summary.textContent = `${info.detailsLabel} · ${info.stage}`;
  const text = document.createElement('pre');
  text.textContent = info.details;
  details.append(summary, text);
  element.replaceChildren(title, hint, details);
}
