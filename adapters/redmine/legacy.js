// Compatibility for v1.0.1 clients only; generic UI never calls these routes.
const { invalid } = require('../../core/adapter-contract');
module.exports = (router, fail) => {
    const { loadSettings } = require('../../core/settings');
    const { createAdapter } = require('..');
    for (const [route, method] of [['/projects','getDestinations'], ['/project-options','getOptions']]) {
        router.post(route, async (req,res) => {
            try {
                const settings = loadSettings();
                if (settings.adapter !== 'redmine') throw invalid('settings_incomplete');
                const result = await createAdapter(settings)[method](req.body || {});
                res.json(method === 'getDestinations' ? {projects:result} : result);
            } catch (error) { fail(res,error); }
        });
    }
};
