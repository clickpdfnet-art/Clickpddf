import { FaqItem } from '../types';

export const FAQ_DATA: FaqItem[] = [
  {
    id: 'privacy-zero-uploads',
    question: 'Are my PDF files ever uploaded to a remote server or saved in the cloud?',
    answer:
      'Supported tools process selected files in your browser instead of sending their contents to ClickPDF’s document-processing servers. The page may still request scripts, fonts, workers, images, advertising, and enabled third-party services. Browser memory is managed by the browser, so closing or refreshing a tab is not a secure-erase guarantee.',
    category: 'security',
    categoryLabel: 'Privacy & Security',
    highlights: [
      'Selected files are processed locally in supported tools',
      'File contents are not sent to ClickPDF processing servers',
      'Page resources and third-party requests may still occur'
    ]
  },
  {
    id: 'how-it-works-technology',
    question: 'How do PDF tools work entirely inside the browser without a backend?',
    answer:
      'Modern web browsers are capable of running near-native compiled binary instructions using WebAssembly (WASM) and high-speed JavaScript runtimes. ClickPDF executes battle-tested PDF parsing libraries (such as pdf-lib and PDF.js) and Web Workers directly on your local CPU. Your device does the computations instead of relying on a slow, remote server queue.',
    category: 'technology',
    categoryLabel: 'How It Works',
    highlights: [
      'Powered by WebAssembly (WASM) & PDF-lib',
      'Uses local CPU and Web Workers',
      'No latency from uploading large files over slow internet'
    ]
  },
  {
    id: 'compliance-gdpr-hipaa',
    question: 'Is ClickPDF safe for sensitive legal, financial, and healthcare documents?',
    answer:
      'Supported tools process selected files in your browser instead of sending their contents to ClickPDF document-processing servers. This can reduce exposure to an external file processor, but does not guarantee device security or regulatory compliance. The page may still request resources, ads, and enabled third-party services; confirm your organization’s controls before handling regulated documents.',
    category: 'compliance',
    categoryLabel: 'Compliance & Safety',
    highlights: [
      'Supported tools process selected files in the browser',
      'Check organizational requirements for regulated data',
      'Browser-based file processing'
    ]
  },
  {
    id: 'ocr-browser-scanned-pdf',
    question: 'How does client-side OCR extract text from scanned PDFs without cloud AI APIs?',
    answer:
      'Our OCR analysis tool uses Tesseract.js compiled into WebAssembly. When you analyze a scanned PDF, the browser renders the pages to an in-memory high-resolution canvas, feeds the pixel data to a local WebAssembly neural worker, and recognizes alphanumeric text patterns entirely on your machine. No scanned images or text snippets are transmitted to external AI endpoints.',
    category: 'features',
    categoryLabel: 'Features & OCR',
    highlights: [
      'Embedded Tesseract.js WebAssembly engine',
      'Runs locally in browser Web Workers',
      'No image or text telemetry sent to cloud APIs'
    ]
  },
  {
    id: 'file-size-limits',
    question: 'Are there any hidden file size limits or daily document restrictions?',
    answer:
      'ClickPDF does not show a fixed daily processing quota, but practical limits depend on the selected tool, browser, device memory, and file. Large documents may take longer or fail; check the individual tool page for its supported formats and requirements.',
    category: 'performance',
    categoryLabel: 'Limits & Performance',
    highlights: [
      'No daily document quotas or usage caps',
      'No subscription paywalls or premium tiers',
      'Handles multi-page documents quickly'
    ]
  },
  {
    id: 'offline-availability',
    question: 'How does ClickPDF run fast in the browser without server uploads?',
    answer:
      'Supported tools process selected files in your browser rather than sending their contents to ClickPDF document-processing servers. The page may still request scripts, fonts, workers, images, ads, and enabled third-party services. Whether a tool can run offline depends on the tool, browser, and resources already loaded.',
    category: 'performance',
    categoryLabel: 'Speed & Privacy',
    highlights: [
      'Selected files are processed in supported browser tools',
      'Local WebAssembly computation',
      'Page and third-party network requests may still occur',
      'Offline availability depends on the tool and loaded resources'
    ]
  },
  {
    id: 'supported-platforms-devices',
    question: 'Which devices and browsers can I use with ClickPDF?',
    answer:
      'ClickPDF is designed for current web browsers on desktop and mobile devices. Available tools and features can vary with browser capabilities, file type, and device resources. Check the individual tool page for its supported formats and requirements.',
    category: 'technology',
    categoryLabel: 'Compatibility & Devices',
    highlights: [
      'Designed for current desktop and mobile browsers',
      'Tool capabilities may vary by browser and device',
      'Check each tool page for file support'
    ]
  }
];
