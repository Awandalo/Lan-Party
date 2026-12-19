export function isDomNode(target: EventTarget | null): target is Node {
  return target !== null && 'nodeType' in target;
}

export function isDomElement(target: EventTarget | null): target is Element {
  return isDomNode(target) && target.nodeType === Node.ELEMENT_NODE;
}

export function isHtmlElement(element: Element | null): element is HTMLElement {
  return element?.namespaceURI === 'http://www.w3.org/1999/xhtml';
}

export function isHtmlInput(element: Element | RadioNodeList | null): element is HTMLInputElement {
  return element !== null && 'localName' in element && element.localName === 'input' && isHtmlElement(element);
}
