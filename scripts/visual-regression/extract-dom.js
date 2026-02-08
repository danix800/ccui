// Extract full page DOM with configurable depth
// Returns a simplified structure focusing on visual-relevant properties
// Usage: agent-browser eval "$(cat scripts/visual-regression/extract-dom.js)" --session <session-name>
(function extractFullDOM(maxDepth) {
  maxDepth = maxDepth || 15;

  function getStructure(el, depth, index) {
    if (depth > maxDepth || !el || el.nodeType !== 1) return null;

    var tag = el.tagName ? el.tagName.toLowerCase() : null;
    if (!tag) return null;
    if (tag === 'script' || tag === 'style' || tag === 'noscript' || tag === 'svg') return null;

    var classes = (el.className && el.className.toString ? el.className.toString() : '').trim();
    var id = el.id || '';

    // Get computed styles relevant to visual layout
    var style = window.getComputedStyle(el);
    var visualStyles = {
      display: style.display,
      visibility: style.visibility,
      opacity: style.opacity,
      position: style.position,
      width: style.width,
      height: style.height,
      margin: style.margin,
      padding: style.padding,
      backgroundColor: style.backgroundColor,
      color: style.color,
      fontSize: style.fontSize,
      fontWeight: style.fontWeight,
      border: style.border,
      borderRadius: style.borderRadius,
      gap: style.gap,
      flexDirection: style.flexDirection,
      justifyContent: style.justifyContent,
      alignItems: style.alignItems
    };

    // Get text content (only direct text, not from children)
    var textContent = '';
    for (var i = 0; i < el.childNodes.length; i++) {
      if (el.childNodes[i].nodeType === 3) {
        textContent += el.childNodes[i].textContent.trim();
      }
    }

    // Process children
    var children = [];
    var childElements = el.children || [];
    for (var j = 0; j < childElements.length; j++) {
      var child = getStructure(childElements[j], depth + 1, j);
      if (child) children.push(child);
    }

    return {
      tag: tag,
      depth: depth,
      index: index,
      id: id || undefined,
      class: classes || undefined,
      styles: visualStyles,
      text: textContent || undefined,
      childCount: children.length,
      children: children.length > 0 ? children : undefined
    };
  }

  // Start from body
  var body = document.body;
  var structure = getStructure(body, 0, 0);
  return JSON.stringify(structure);
})()
