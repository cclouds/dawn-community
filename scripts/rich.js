import MarkdownIt from 'markdown-it'
import hljs from 'highlight.js/lib/common'
const md = new MarkdownIt({
  html: false,
  breaks: true,
  highlight(code, lang) {
    if (code.length > 50000 || !hljs.getLanguage(lang)) return ''
    return hljs.highlight(code, { language: lang, ignoreIllegals: true }).value
  },
}).disable('image')
md.validateLink = (url) => /^https:\/\//i.test(url)
export const markdown = (text) => md.render(text)
