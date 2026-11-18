import React, { useState } from 'react';

const Support = () => {
  const [faqIndex, setFaqIndex] = useState(null); // State to track open FAQ

  const faqs = [
    { question: "How can I track my order?", answer: "You can track your order through the 'Order Tracking' section under your profile." },
    { question: "What is your refund policy?", answer: "Refunds are available within 30 days of purchase for eligible products." },
    { question: "How do I update my account information?", answer: "Go to 'Settings' in your profile and update your account information." },
    { question: "How do I contact customer support?", answer: "You can use the contact form below or start a live chat." },
  ];

  const toggleFaq = (index) => {
    setFaqIndex(faqIndex === index ? null : index); // Toggle the clicked FAQ
  };

  return (
    <div className="settings-panel settings-faq">
      {/* Header */}

      <div className="mx-auto">
        {/* FAQ Section */}
        <section className="mb-16">
          <h2 className="text-2xl font-semibold text-gray-800 mb-6">Frequently Asked Questions</h2>
          <div className="space-y-4">
            {faqs.map((faq, index) => (
              <div key={index} className="overflow-hidden shadow rounded-lg">
                <button
                  type="button"
                  aria-expanded={faqIndex === index}
                  aria-controls={`faq-answer-${index}`}
                  onClick={() => toggleFaq(index)}
                  className="faq-question w-full text-left px-6 py-4 font-medium flex justify-between items-center"
                >
                  <span>{faq.question}</span>
                  <span>{faqIndex === index ? "-" : "+"}</span>
                </button>
                {faqIndex === index && (
                  <div id={`faq-answer-${index}`} className="faq-answer px-6 py-4">{faq.answer}</div>
                )}
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};

export default Support;
