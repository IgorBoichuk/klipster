// Мікророзмітка schema.org. «<» екрануємо, щоб текст із бази не міг закрити тег <script>
export const JsonLd = ({ data }: { data: object }) => (
	<script type='application/ld+json' dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, '\\u003c') }} />
);
